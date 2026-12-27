import { occupiedDaysInPeriod, parseIsoDate, periodDayCount } from "./dates";
import { fromCents, mulCents, sumCents, toCents } from "./money";
import {
  BuildingReconciliation,
  BuildingSetup,
  CapResult,
  EngineError,
  GlLine,
  LeaseInput,
  LineAdjustment,
  TenantReconciliation,
} from "./types";

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function lineMatchesExclusion(line: GlLine, exclusions: string[]): string | null {
  const haystack = normalize(
    [line.account, line.description, line.category, ...line.exclusionTags].join(" "),
  );
  for (const exclusion of exclusions) {
    const needle = normalize(exclusion);
    if (needle.length > 0 && haystack.includes(needle)) {
      return exclusion.trim();
    }
  }
  return null;
}

export function resolveProRataShare(
  lease: LeaseInput,
  building: BuildingSetup,
): { share: number; source: "override" | "rsf" } {
  if (building.totalRsf <= 0) {
    throw new EngineError("Building rentable square footage must be greater than zero.");
  }
  if (lease.leasedRsf < 0) {
    throw new EngineError(`${lease.tenantName}: leased RSF cannot be negative.`);
  }
  if (lease.proRataShare != null) {
    if (!(lease.proRataShare >= 0) || !Number.isFinite(lease.proRataShare)) {
      throw new EngineError(`${lease.tenantName}: pro-rata share override is invalid.`);
    }
    return { share: lease.proRataShare, source: "override" };
  }
  return { share: lease.leasedRsf / building.totalRsf, source: "rsf" };
}

function assertBuilding(building: BuildingSetup): void {
  if (!building.name.trim()) throw new EngineError("Building name is required.");
  if (!(building.totalRsf > 0)) {
    throw new EngineError("Building rentable square footage must be greater than zero.");
  }
  if (
    !(building.actualOccupancyPct > 0) ||
    building.actualOccupancyPct > 100 ||
    !Number.isFinite(building.actualOccupancyPct)
  ) {
    throw new EngineError("Actual average occupancy must be greater than 0% and at most 100%.");
  }
  periodDayCount(building.periodStart, building.periodEnd);
}

function grossUpFactor(
  building: BuildingSetup,
  lease: LeaseInput,
): { applied: boolean; factor: number } {
  if (!lease.grossUpEnabled) return { applied: false, factor: 1 };
  if (
    !(lease.grossUpThresholdPct > 0) ||
    lease.grossUpThresholdPct > 100 ||
    !Number.isFinite(lease.grossUpThresholdPct)
  ) {
    throw new EngineError(
      `${lease.tenantName}: gross-up threshold must be greater than 0% and at most 100%.`,
    );
  }
  if (building.actualOccupancyPct >= lease.grossUpThresholdPct) {
    return { applied: false, factor: 1 };
  }
  return {
    applied: true,
    factor: lease.grossUpThresholdPct / building.actualOccupancyPct,
  };
}

function applyCap(
  lease: LeaseInput,
  building: BuildingSetup,
  actualControllableCents: number,
): { cap: CapResult; cappedCents: number } {
  const actual = fromCents(actualControllableCents);
  if (lease.capMode === "NONE") {
    return {
      cappedCents: actualControllableCents,
      cap: {
        mode: "NONE",
        applied: false,
        rate: null,
        referenceAmount: null,
        yearsElapsed: null,
        ceiling: null,
        actualControllable: actual,
        cappedControllable: actual,
        reduction: 0,
      },
    };
  }

  if (lease.capRate == null || !(lease.capRate >= 0) || !Number.isFinite(lease.capRate)) {
    throw new EngineError(`${lease.tenantName}: a cap rate is required when a CAM cap applies.`);
  }

  let ceilingCents: number;
  let referenceAmount: number;
  let yearsElapsed: number | null = null;

  if (lease.capMode === "NON_CUMULATIVE") {
    if (lease.priorYearControllable == null || !Number.isFinite(lease.priorYearControllable)) {
      throw new EngineError(
        `${lease.tenantName}: prior-year controllable CAM is required for a non-cumulative cap.`,
      );
    }
    referenceAmount = lease.priorYearControllable;
    ceilingCents = mulCents(toCents(lease.priorYearControllable), 1 + lease.capRate);
  } else {
    if (lease.baseYearControllable == null || !Number.isFinite(lease.baseYearControllable)) {
      throw new EngineError(
        `${lease.tenantName}: base-year controllable CAM is required for a cumulative cap.`,
      );
    }
    if (lease.capBaseYear == null || !Number.isInteger(lease.capBaseYear)) {
      throw new EngineError(
        `${lease.tenantName}: cap base year is required for a cumulative cap.`,
      );
    }
    const reconYear = parseIsoDate(building.periodEnd).getUTCFullYear();
    yearsElapsed = reconYear - lease.capBaseYear;
    if (yearsElapsed < 0) {
      throw new EngineError(
        `${lease.tenantName}: cap base year ${lease.capBaseYear} is after the reconciliation year ${reconYear}.`,
      );
    }
    referenceAmount = lease.baseYearControllable;
    const compound = (1 + lease.capRate) ** yearsElapsed;
    ceilingCents = mulCents(toCents(lease.baseYearControllable), compound);
  }

  const cappedCents = Math.min(actualControllableCents, ceilingCents);
  const ceiling = fromCents(ceilingCents);
  return {
    cappedCents,
    cap: {
      mode: lease.capMode,
      applied: cappedCents < actualControllableCents,
      rate: lease.capRate,
      referenceAmount,
      yearsElapsed,
      ceiling,
      actualControllable: actual,
      cappedControllable: fromCents(cappedCents),
      reduction: fromCents(actualControllableCents - cappedCents),
    },
  };
}

function adminFeeBaseCents(
  lease: LeaseInput,
  lines: LineAdjustment[],
  controllableAfterCapCents: number,
  nonControllableCents: number,
): number {
  if (lease.adminFeeBase === "CONTROLLABLE_ONLY") {
    return controllableAfterCapCents;
  }
  if (lease.adminFeeBase === "ALL_CAM") {
    return controllableAfterCapCents + nonControllableCents;
  }
  // EXCLUDING_TAXES_INSURANCE: start from the post-cap CAM pool and remove tax/insurance.
  // Cap reduction is applied only to controllable expenses, so tax/insurance stay at adjusted amounts.
  const taxInsuranceCents = sumCents(
    lines
      .filter((line) => !line.excluded && (line.adminClass === "TAX" || line.adminClass === "INSURANCE"))
      .map((line) => toCents(line.adjustedAmount)),
  );
  return controllableAfterCapCents + nonControllableCents - taxInsuranceCents;
}

function stopDeduction(
  lease: LeaseInput,
  share: number,
): { cents: number; note: string } {
  if (lease.expenseStructure === "NNN") {
    return { cents: 0, note: "NNN lease: no base-year or expense-stop deduction." };
  }
  if (lease.expenseStructure === "BASE_YEAR") {
    if (lease.baseYearAmount == null || !Number.isFinite(lease.baseYearAmount)) {
      throw new EngineError(`${lease.tenantName}: base-year amount is required for a base-year lease.`);
    }
    return {
      cents: toCents(lease.baseYearAmount),
      note: `Base-year deduction of building operating expenses: ${lease.baseYearAmount.toFixed(2)}.`,
    };
  }
  if (lease.expenseStopAmount == null || !Number.isFinite(lease.expenseStopAmount)) {
    throw new EngineError(`${lease.tenantName}: expense stop amount is required.`);
  }
  if (lease.expenseStopUnit === "FIXED") {
    return {
      cents: toCents(lease.expenseStopAmount),
      note: `Fixed expense stop deducted from the building pool: ${lease.expenseStopAmount.toFixed(2)}.`,
    };
  }
  if (lease.expenseStopUnit === "PER_SF") {
    if (!(share > 0)) {
      throw new EngineError(
        `${lease.tenantName}: a positive pro-rata share is required to apply a $/SF expense stop.`,
      );
    }
    const tenantStop = lease.expenseStopAmount * lease.leasedRsf;
    const poolEquivalent = tenantStop / share;
    return {
      cents: toCents(poolEquivalent),
      note:
        `Expense stop ${lease.expenseStopAmount.toFixed(2)}/SF × ${lease.leasedRsf} RSF = ` +
        `${tenantStop.toFixed(2)} tenant stop, converted to a building-pool deduction of ` +
        `${poolEquivalent.toFixed(2)} so that after pro-rata share the tenant deduction equals the $/SF stop.`,
    };
  }
  throw new EngineError(`${lease.tenantName}: expense stop unit must be FIXED or PER_SF.`);
}

export function reconcileTenant(
  building: BuildingSetup,
  glLines: GlLine[],
  lease: LeaseInput,
): TenantReconciliation {
  assertBuilding(building);
  if (!lease.tenantName.trim()) throw new EngineError("Tenant name is required.");
  if (!(lease.adminFeePct >= 0) || !Number.isFinite(lease.adminFeePct)) {
    throw new EngineError(`${lease.tenantName}: admin fee percent is invalid.`);
  }

  const totalDays = periodDayCount(building.periodStart, building.periodEnd);
  const occupiedDays = occupiedDaysInPeriod(
    building.periodStart,
    building.periodEnd,
    lease.occupancyStart,
    lease.occupancyEnd,
  );
  const { share, source } = resolveProRataShare(lease, building);
  const gross = grossUpFactor(building, lease);

  const lines: LineAdjustment[] = glLines.map((line) => {
    const exclusionReason = lineMatchesExclusion(line, lease.exclusions);
    const excluded = exclusionReason != null;
    const originalCents = toCents(line.amount);
    const includedCents = excluded ? 0 : originalCents;
    const applyGross = !excluded && line.variable && gross.applied;
    const adjustedCents = applyGross ? mulCents(includedCents, gross.factor) : includedCents;
    return {
      lineId: line.id,
      account: line.account,
      description: line.description,
      category: line.category,
      originalAmount: fromCents(originalCents),
      excluded,
      exclusionReason,
      includedAmount: fromCents(includedCents),
      variable: line.variable,
      controllable: line.controllable,
      adminClass: line.adminClass,
      grossUpApplied: applyGross,
      grossUpFactor: applyGross ? gross.factor : 1,
      adjustedAmount: fromCents(adjustedCents),
    };
  });

  const excludedTotalCents = sumCents(
    lines.filter((line) => line.excluded).map((line) => toCents(line.originalAmount)),
  );
  const includedTotalCents = sumCents(lines.map((line) => toCents(line.includedAmount)));
  const adjustedTotalCents = sumCents(lines.map((line) => toCents(line.adjustedAmount)));
  const controllableActualCents = sumCents(
    lines
      .filter((line) => !line.excluded && line.controllable)
      .map((line) => toCents(line.adjustedAmount)),
  );
  const nonControllableCents = sumCents(
    lines
      .filter((line) => !line.excluded && !line.controllable)
      .map((line) => toCents(line.adjustedAmount)),
  );

  const { cap, cappedCents } = applyCap(lease, building, controllableActualCents);
  const feeBaseCents = adminFeeBaseCents(lease, lines, cappedCents, nonControllableCents);
  const adminFeeCents = mulCents(feeBaseCents, lease.adminFeePct);
  const recoverableBeforeStopCents = cappedCents + nonControllableCents + adminFeeCents;
  const stop = stopDeduction(lease, share);
  const recoverableAfterStopCents = Math.max(0, recoverableBeforeStopCents - stop.cents);
  const shareCents = mulCents(recoverableAfterStopCents, share);
  const prorationFactor = totalDays === 0 ? 0 : occupiedDays / totalDays;
  const proratedCents = mulCents(shareCents, prorationFactor);
  const paymentsCents = toCents(lease.estimatedPayments);
  const netCents = proratedCents - paymentsCents;

  let outcome: TenantReconciliation["outcome"] = "SETTLED";
  if (netCents > 0) outcome = "BALANCE_DUE";
  if (netCents < 0) outcome = "CREDIT_DUE";

  return {
    tenantId: lease.tenantId,
    tenantName: lease.tenantName,
    suite: lease.suite,
    leasedRsf: lease.leasedRsf,
    proRataShare: share,
    proRataSource: source,
    occupiedDays,
    totalDays,
    prorationFactor,
    lines,
    excludedTotal: fromCents(excludedTotalCents),
    includedTotal: fromCents(includedTotalCents),
    grossUpApplied: gross.applied,
    grossUpFactor: gross.factor,
    adjustedTotal: fromCents(adjustedTotalCents),
    controllableActual: fromCents(controllableActualCents),
    nonControllable: fromCents(nonControllableCents),
    cap,
    controllableAfterCap: fromCents(cappedCents),
    adminFeeBaseAmount: fromCents(feeBaseCents),
    adminFee: fromCents(adminFeeCents),
    recoverableBeforeStop: fromCents(recoverableBeforeStopCents),
    stopDeduction: fromCents(stop.cents),
    stopDeductionNote: stop.note,
    recoverableAfterStop: fromCents(recoverableAfterStopCents),
    tenantShareBeforeProration: fromCents(shareCents),
    tenantShareAfterProration: fromCents(proratedCents),
    estimatedPayments: fromCents(paymentsCents),
    netTrueUp: fromCents(netCents),
    outcome,
  };
}

export function reconcileBuilding(
  building: BuildingSetup,
  glLines: GlLine[],
  leases: LeaseInput[],
): BuildingReconciliation {
  assertBuilding(building);
  if (leases.length === 0) {
    throw new EngineError("At least one signed-off tenant lease is required.");
  }
  const tenants = leases.map((lease) => reconcileTenant(building, glLines, lease));
  const totalBalanceDue = fromCents(
    sumCents(tenants.filter((t) => t.netTrueUp > 0).map((t) => toCents(t.netTrueUp))),
  );
  const totalCreditsDue = fromCents(
    sumCents(tenants.filter((t) => t.netTrueUp < 0).map((t) => toCents(-t.netTrueUp))),
  );
  const netReceivable = fromCents(sumCents(tenants.map((t) => toCents(t.netTrueUp))));
  return {
    building,
    totalDays: periodDayCount(building.periodStart, building.periodEnd),
    tenants,
    totalBalanceDue,
    totalCreditsDue,
    netReceivable,
  };
}

import { describe, expect, it } from "vitest";
import { inclusiveDays, occupiedDaysInPeriod, parseIsoDate, periodDayCount } from "./dates";
import { fromCents, mulCents, toCents } from "./money";
import { reconcileBuilding, reconcileTenant } from "./reconcile";
import type { BuildingSetup, GlLine, LeaseInput } from "./types";
import { EngineError } from "./types";

const building: BuildingSetup = {
  name: "Test Plaza",
  address: "1 Main Street",
  totalRsf: 10_000,
  periodStart: "2025-01-01",
  periodEnd: "2025-12-31",
  actualOccupancyPct: 100,
};

function line(partial: Partial<GlLine> & Pick<GlLine, "id" | "amount">): GlLine {
  return {
    account: partial.account ?? partial.id,
    description: partial.description ?? partial.id,
    controllable: partial.controllable ?? true,
    variable: partial.variable ?? false,
    category: partial.category ?? "CAM",
    exclusionTags: partial.exclusionTags ?? [],
    adminClass: partial.adminClass ?? "OTHER",
    ...partial,
  };
}

function lease(partial: Partial<LeaseInput> = {}): LeaseInput {
  return {
    tenantId: "t1",
    tenantName: "Alpha LLC",
    suite: "100",
    leasedRsf: 2_000,
    proRataShare: 0.2,
    occupancyStart: "2025-01-01",
    occupancyEnd: "2025-12-31",
    expenseStructure: "NNN",
    baseYearAmount: null,
    expenseStopAmount: null,
    expenseStopUnit: null,
    capMode: "NONE",
    capRate: null,
    priorYearControllable: null,
    baseYearControllable: null,
    capBaseYear: null,
    exclusions: [],
    grossUpEnabled: false,
    grossUpThresholdPct: 95,
    adminFeePct: 0,
    adminFeeBase: "ALL_CAM",
    estimatedPayments: 0,
    ...partial,
  };
}

const baseGl: GlLine[] = [
  line({ id: "jan", account: "6100", description: "Janitorial", amount: 10_000, variable: true, controllable: true }),
  line({ id: "tax", account: "6500", description: "Real Estate Taxes", amount: 20_000, variable: false, controllable: false, category: "Taxes", adminClass: "TAX" }),
  line({ id: "ins", account: "6400", description: "Property Insurance", amount: 5_000, variable: false, controllable: false, category: "Insurance", adminClass: "INSURANCE" }),
  line({ id: "capex", account: "6900", description: "HVAC replacement", amount: 8_000, variable: false, controllable: true, category: "Capital Expenditures", exclusionTags: ["Capital Expenditures"] }),
];

describe("money", () => {
  it("rounds half up to cents", () => {
    expect(toCents(1.005)).toBe(101);
    expect(toCents(1.004)).toBe(100);
    expect(toCents(-1.005)).toBe(-101);
    expect(fromCents(199)).toBe(1.99);
  });

  it("multiplies cents with half-up rounding", () => {
    expect(mulCents(10_000, 1 / 3)).toBe(3333);
    expect(mulCents(100, 0.955)).toBe(96);
  });
});

describe("dates", () => {
  it("counts a non-leap reconciliation year as 365 inclusive days", () => {
    expect(periodDayCount("2025-01-01", "2025-12-31")).toBe(365);
  });

  it("counts a leap year as 366 inclusive days", () => {
    expect(periodDayCount("2024-01-01", "2024-12-31")).toBe(366);
    expect(inclusiveDays(parseIsoDate("2024-02-01"), parseIsoDate("2024-02-29"))).toBe(29);
  });

  it("prorates a partial-year occupancy with exact calendar days", () => {
    expect(occupiedDaysInPeriod("2025-01-01", "2025-12-31", "2025-07-01", "2025-12-31")).toBe(184);
    expect(occupiedDaysInPeriod("2025-01-01", "2025-12-31", "2024-06-01", "2026-01-31")).toBe(365);
    expect(occupiedDaysInPeriod("2025-01-01", "2025-12-31", "2026-01-01", "2026-06-01")).toBe(0);
  });
});

describe("NNN reconciliation", () => {
  it("shares the recoverable pool and subtracts estimates", () => {
    const result = reconcileTenant(building, baseGl, lease({ estimatedPayments: 4_000 }));
    // Recoverable = 10000 + 20000 + 5000 + 8000 = 43000; share 20% = 8600; net = 4600
    expect(result.recoverableAfterStop).toBe(43_000);
    expect(result.tenantShareAfterProration).toBe(8_600);
    expect(result.netTrueUp).toBe(4_600);
    expect(result.outcome).toBe("BALANCE_DUE");
  });

  it("returns a credit when estimates exceed the tenant share", () => {
    const result = reconcileTenant(building, baseGl, lease({ estimatedPayments: 10_000 }));
    expect(result.netTrueUp).toBe(-1_400);
    expect(result.outcome).toBe("CREDIT_DUE");
  });

  it("auto-calculates pro-rata share from RSF when no override is set", () => {
    const result = reconcileTenant(
      building,
      [line({ id: "cam", amount: 10_000 })],
      lease({ proRataShare: null, leasedRsf: 2_500 }),
    );
    expect(result.proRataSource).toBe("rsf");
    expect(result.proRataShare).toBe(0.25);
    expect(result.tenantShareAfterProration).toBe(2_500);
  });
});

describe("exclusions", () => {
  it("removes tenant-specific excluded categories before any other step", () => {
    const result = reconcileTenant(
      building,
      baseGl,
      lease({ exclusions: ["Capital Expenditures"] }),
    );
    const capex = result.lines.find((row) => row.lineId === "capex");
    expect(capex?.excluded).toBe(true);
    expect(capex?.adjustedAmount).toBe(0);
    expect(result.excludedTotal).toBe(8_000);
    expect(result.recoverableAfterStop).toBe(35_000);
    expect(result.tenantShareAfterProration).toBe(7_000);
  });
});

describe("gross-up", () => {
  const vacantBuilding = { ...building, actualOccupancyPct: 80 };

  it("grosses up only variable expenses when occupancy is below the threshold", () => {
    const result = reconcileTenant(
      vacantBuilding,
      baseGl,
      lease({ grossUpEnabled: true, grossUpThresholdPct: 95, exclusions: ["Capital Expenditures"] }),
    );
    const jan = result.lines.find((row) => row.lineId === "jan");
    const tax = result.lines.find((row) => row.lineId === "tax");
    expect(result.grossUpApplied).toBe(true);
    expect(result.grossUpFactor).toBeCloseTo(95 / 80, 10);
    // 10000 * 95/80 = 11875
    expect(jan?.adjustedAmount).toBe(11_875);
    expect(jan?.grossUpApplied).toBe(true);
    expect(tax?.adjustedAmount).toBe(20_000);
    expect(tax?.grossUpApplied).toBe(false);
    expect(result.adjustedTotal).toBe(11_875 + 20_000 + 5_000);
  });

  it("does not gross up when occupancy meets the threshold", () => {
    const result = reconcileTenant(
      { ...building, actualOccupancyPct: 95 },
      baseGl,
      lease({ grossUpEnabled: true, grossUpThresholdPct: 95 }),
    );
    expect(result.grossUpApplied).toBe(false);
    expect(result.lines.find((row) => row.lineId === "jan")?.adjustedAmount).toBe(10_000);
  });

  it("does not gross down when occupancy is above the threshold", () => {
    const result = reconcileTenant(
      { ...building, actualOccupancyPct: 98 },
      baseGl,
      lease({ grossUpEnabled: true, grossUpThresholdPct: 95 }),
    );
    expect(result.grossUpApplied).toBe(false);
    expect(result.adjustedTotal).toBe(43_000);
  });

  it("does not gross up when the clause is disabled", () => {
    const result = reconcileTenant(
      vacantBuilding,
      baseGl,
      lease({ grossUpEnabled: false, grossUpThresholdPct: 95 }),
    );
    expect(result.grossUpApplied).toBe(false);
    expect(result.lines.find((row) => row.lineId === "jan")?.adjustedAmount).toBe(10_000);
  });

  it("rounds each grossed-up line to the nearest cent", () => {
    const result = reconcileTenant(
      { ...building, actualOccupancyPct: 88 },
      [line({ id: "jan", amount: 28_640, variable: true })],
      lease({ grossUpEnabled: true, grossUpThresholdPct: 95, proRataShare: 1 }),
    );
    // 28640 * 95 / 88 = 30918.1818... -> 30918.18
    expect(result.lines[0].adjustedAmount).toBe(30_918.18);
  });
});

describe("controllable CAM caps", () => {
  const gl = [
    line({ id: "ctrl", amount: 12_000, controllable: true }),
    line({ id: "tax", amount: 8_000, controllable: false, category: "Taxes", adminClass: "TAX" }),
  ];

  it("applies a non-cumulative cap when actual controllable exceeds the ceiling", () => {
    const result = reconcileTenant(
      building,
      gl,
      lease({
        capMode: "NON_CUMULATIVE",
        capRate: 0.05,
        priorYearControllable: 10_000,
        proRataShare: 1,
      }),
    );
    // ceiling = 10000 * 1.05 = 10500
    expect(result.cap.ceiling).toBe(10_500);
    expect(result.cap.applied).toBe(true);
    expect(result.controllableAfterCap).toBe(10_500);
    expect(result.nonControllable).toBe(8_000);
    expect(result.recoverableAfterStop).toBe(18_500);
  });

  it("does not reduce controllable CAM when the non-cumulative ceiling is higher", () => {
    const result = reconcileTenant(
      building,
      gl,
      lease({
        capMode: "NON_CUMULATIVE",
        capRate: 0.05,
        priorYearControllable: 12_000,
        proRataShare: 1,
      }),
    );
    expect(result.cap.ceiling).toBe(12_600);
    expect(result.cap.applied).toBe(false);
    expect(result.controllableAfterCap).toBe(12_000);
  });

  it("applies a cumulative compounding cap from the base year", () => {
    const result = reconcileTenant(
      building,
      gl,
      lease({
        capMode: "CUMULATIVE",
        capRate: 0.04,
        baseYearControllable: 10_000,
        capBaseYear: 2022,
        proRataShare: 1,
      }),
    );
    // 2025 - 2022 = 3; 10000 * 1.04^3 = 11248.64
    expect(result.cap.yearsElapsed).toBe(3);
    expect(result.cap.ceiling).toBe(11_248.64);
    expect(result.controllableAfterCap).toBe(11_248.64);
    expect(result.recoverableAfterStop).toBe(19_248.64);
  });

  it("requires prior-year controllable CAM for a non-cumulative cap", () => {
    expect(() =>
      reconcileTenant(building, gl, lease({ capMode: "NON_CUMULATIVE", capRate: 0.05 })),
    ).toThrow(EngineError);
  });
});

describe("admin fee", () => {
  const gl = [
    line({ id: "ctrl", amount: 10_000, controllable: true }),
    line({ id: "util", amount: 4_000, controllable: false, category: "Utilities" }),
    line({ id: "tax", amount: 6_000, controllable: false, category: "Taxes", adminClass: "TAX" }),
    line({ id: "ins", amount: 2_000, controllable: false, category: "Insurance", adminClass: "INSURANCE" }),
  ];

  it("charges the fee on all CAM after the cap", () => {
    const result = reconcileTenant(
      building,
      gl,
      lease({ adminFeePct: 0.04, adminFeeBase: "ALL_CAM", proRataShare: 1 }),
    );
    expect(result.adminFeeBaseAmount).toBe(22_000);
    expect(result.adminFee).toBe(880);
    expect(result.recoverableAfterStop).toBe(22_880);
  });

  it("charges the fee on controllable CAM only", () => {
    const result = reconcileTenant(
      building,
      gl,
      lease({ adminFeePct: 0.03, adminFeeBase: "CONTROLLABLE_ONLY", proRataShare: 1 }),
    );
    expect(result.adminFeeBaseAmount).toBe(10_000);
    expect(result.adminFee).toBe(300);
  });

  it("excludes taxes and insurance from the fee base", () => {
    const result = reconcileTenant(
      building,
      gl,
      lease({ adminFeePct: 0.05, adminFeeBase: "EXCLUDING_TAXES_INSURANCE", proRataShare: 1 }),
    );
    expect(result.adminFeeBaseAmount).toBe(14_000);
    expect(result.adminFee).toBe(700);
    expect(result.recoverableAfterStop).toBe(22_700);
  });

  it("computes the fee after the controllable cap", () => {
    const result = reconcileTenant(
      building,
      gl,
      lease({
        capMode: "NON_CUMULATIVE",
        capRate: 0,
        priorYearControllable: 8_000,
        adminFeePct: 0.1,
        adminFeeBase: "CONTROLLABLE_ONLY",
        proRataShare: 1,
      }),
    );
    expect(result.controllableAfterCap).toBe(8_000);
    expect(result.adminFee).toBe(800);
  });
});

describe("base year and expense stop", () => {
  const gl = [line({ id: "cam", amount: 50_000, controllable: true })];

  it("deducts the base-year amount and floors at zero", () => {
    const above = reconcileTenant(
      building,
      gl,
      lease({ expenseStructure: "BASE_YEAR", baseYearAmount: 40_000, proRataShare: 0.2 }),
    );
    expect(above.recoverableAfterStop).toBe(10_000);
    expect(above.tenantShareAfterProration).toBe(2_000);

    const below = reconcileTenant(
      building,
      gl,
      lease({ expenseStructure: "BASE_YEAR", baseYearAmount: 60_000, proRataShare: 0.2 }),
    );
    expect(below.recoverableAfterStop).toBe(0);
    expect(below.tenantShareAfterProration).toBe(0);
  });

  it("deducts a fixed expense stop from the building pool", () => {
    const result = reconcileTenant(
      building,
      gl,
      lease({
        expenseStructure: "EXPENSE_STOP",
        expenseStopAmount: 45_000,
        expenseStopUnit: "FIXED",
        proRataShare: 0.5,
      }),
    );
    expect(result.recoverableAfterStop).toBe(5_000);
    expect(result.tenantShareAfterProration).toBe(2_500);
  });

  it("applies a $/SF expense stop so the tenant deduction equals stop times leased RSF", () => {
    const result = reconcileTenant(
      building,
      gl,
      lease({
        expenseStructure: "EXPENSE_STOP",
        expenseStopAmount: 8.5,
        expenseStopUnit: "PER_SF",
        leasedRsf: 2_000,
        proRataShare: 0.2,
      }),
    );
    // Tenant stop = 8.50 * 2000 = 17000. Pool equivalent = 17000 / 0.2 = 85000.
    // Recoverable 50000 - 85000 floors at 0.
    expect(result.stopDeduction).toBe(85_000);
    expect(result.recoverableAfterStop).toBe(0);

    const owing = reconcileTenant(
      building,
      [line({ id: "cam", amount: 100_000 })],
      lease({
        expenseStructure: "EXPENSE_STOP",
        expenseStopAmount: 8.5,
        expenseStopUnit: "PER_SF",
        leasedRsf: 2_000,
        proRataShare: 0.2,
      }),
    );
    // share of pool = 20000; tenant stop = 17000; tenant pays 3000
    expect(owing.recoverableAfterStop).toBe(15_000);
    expect(owing.tenantShareAfterProration).toBe(3_000);
  });
});

describe("partial-year proration", () => {
  it("prorates the tenant share by occupied days over period days", () => {
    const result = reconcileTenant(
      building,
      [line({ id: "cam", amount: 36_500 })],
      lease({
        occupancyStart: "2025-07-01",
        occupancyEnd: "2025-12-31",
        proRataShare: 1,
      }),
    );
    expect(result.occupiedDays).toBe(184);
    expect(result.totalDays).toBe(365);
    // 36500 * 184/365 = 18400 exactly
    expect(result.tenantShareBeforeProration).toBe(36_500);
    expect(result.tenantShareAfterProration).toBe(18_400);
  });

  it("uses 366 days in a leap-year period", () => {
    const leapBuilding = {
      ...building,
      periodStart: "2024-01-01",
      periodEnd: "2024-12-31",
    };
    const result = reconcileTenant(
      leapBuilding,
      [line({ id: "cam", amount: 36_600 })],
      lease({
        occupancyStart: "2024-02-01",
        occupancyEnd: "2024-02-29",
        proRataShare: 1,
      }),
    );
    expect(result.totalDays).toBe(366);
    expect(result.occupiedDays).toBe(29);
    // 36600 * 29/366 = 2900
    expect(result.tenantShareAfterProration).toBe(2_900);
  });
});

describe("penny reconciliation and full pipeline", () => {
  it("keeps every money output on a cent boundary through the full clause stack", () => {
    const result = reconcileTenant(
      { ...building, actualOccupancyPct: 88 },
      [
        line({ id: "jan", amount: 12_345.67, variable: true, controllable: true }),
        line({ id: "tax", amount: 8_765.43, variable: false, controllable: false, category: "Taxes", adminClass: "TAX" }),
        line({ id: "capex", amount: 999.99, category: "Capital Expenditures", exclusionTags: ["Capital Expenditures"] }),
      ],
      lease({
        exclusions: ["Capital Expenditures"],
        grossUpEnabled: true,
        grossUpThresholdPct: 95,
        capMode: "NON_CUMULATIVE",
        capRate: 0.05,
        priorYearControllable: 12_000,
        adminFeePct: 0.04,
        adminFeeBase: "ALL_CAM",
        expenseStructure: "BASE_YEAR",
        baseYearAmount: 5_000,
        occupancyStart: "2025-03-01",
        occupancyEnd: "2025-12-31",
        proRataShare: 0.173333,
        estimatedPayments: 1_234.56,
      }),
    );

    const moneyFields = [
      result.excludedTotal,
      result.includedTotal,
      result.adjustedTotal,
      result.controllableActual,
      result.nonControllable,
      result.controllableAfterCap,
      result.adminFee,
      result.recoverableBeforeStop,
      result.stopDeduction,
      result.recoverableAfterStop,
      result.tenantShareBeforeProration,
      result.tenantShareAfterProration,
      result.estimatedPayments,
      result.netTrueUp,
    ];
    for (const value of moneyFields) {
      expect(Math.round(value * 100)).toBe(toCents(value));
    }
    expect(result.occupiedDays).toBe(306);
    expect(result.netTrueUp).toBe(
      fromCents(toCents(result.tenantShareAfterProration) - toCents(result.estimatedPayments)),
    );
  });

  it("reconciles a multi-tenant building independently per lease", () => {
    const result = reconcileBuilding(building, baseGl, [
      lease({ tenantId: "a", tenantName: "A", exclusions: ["Capital Expenditures"], estimatedPayments: 1_000 }),
      lease({ tenantId: "b", tenantName: "B", proRataShare: 0.3, estimatedPayments: 20_000 }),
    ]);
    expect(result.tenants).toHaveLength(2);
    expect(result.tenants[0].recoverableAfterStop).toBe(35_000);
    expect(result.tenants[1].recoverableAfterStop).toBe(43_000);
    expect(result.tenants[1].outcome).toBe("CREDIT_DUE");
    expect(result.totalBalanceDue).toBeGreaterThan(0);
    expect(result.totalCreditsDue).toBeGreaterThan(0);
  });
});

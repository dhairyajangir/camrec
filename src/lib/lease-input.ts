import type { LeaseInput } from "@/engine/types";
import type { ExtractedLease } from "./citations";

export function leaseInputFromExtracted(
  tenantId: string,
  fields: ExtractedLease,
  estimatedPayments: number,
): LeaseInput {
  const sharePct = fields.proRataSharePct.value;
  return {
    tenantId,
    tenantName: fields.tenantName.value.trim(),
    suite: fields.suite.value.trim(),
    leasedRsf: fields.leasedRsf.value,
    proRataShare: sharePct == null ? null : sharePct / 100,
    occupancyStart: fields.occupancyStart.value,
    occupancyEnd: fields.occupancyEnd.value,
    expenseStructure: fields.expenseStructure.value,
    baseYearAmount: fields.baseYearAmount.value,
    expenseStopAmount: fields.expenseStopAmount.value,
    expenseStopUnit: fields.expenseStopUnit.value,
    capMode: fields.capMode.value,
    capRate: fields.capRatePct.value == null ? null : fields.capRatePct.value / 100,
    priorYearControllable: fields.priorYearControllable.value,
    baseYearControllable: fields.baseYearControllable.value,
    capBaseYear: fields.capBaseYear.value,
    exclusions: fields.exclusions.value,
    grossUpEnabled: fields.grossUpEnabled.value,
    grossUpThresholdPct: fields.grossUpThresholdPct.value,
    adminFeePct: fields.adminFeePct.value / 100,
    adminFeeBase: fields.adminFeeBase.value,
    estimatedPayments,
  };
}

/** Domain types for the deterministic CAM reconciliation engine. No I/O, no LLM. */

export type ExpenseStructure = "NNN" | "BASE_YEAR" | "EXPENSE_STOP";
export type ExpenseStopUnit = "FIXED" | "PER_SF";
export type CapMode = "NONE" | "NON_CUMULATIVE" | "CUMULATIVE";
export type AdminFeeBase =
  | "ALL_CAM"
  | "CONTROLLABLE_ONLY"
  | "EXCLUDING_TAXES_INSURANCE";
export type AdminClass = "TAX" | "INSURANCE" | "OTHER";

export interface BuildingSetup {
  name: string;
  address: string;
  totalRsf: number;
  periodStart: string;
  periodEnd: string;
  /** Actual average occupancy for the period, as a percent (e.g. 88 for 88%). */
  actualOccupancyPct: number;
}

export interface GlLine {
  id: string;
  account: string;
  description: string;
  /** Signed dollars. Credits are negative. */
  amount: number;
  controllable: boolean;
  /** Subject to gross-up when the tenant's lease enables it. */
  variable: boolean;
  category: string;
  exclusionTags: string[];
  adminClass: AdminClass;
}

export interface LeaseInput {
  tenantId: string;
  tenantName: string;
  suite: string;
  leasedRsf: number;
  /**
   * Explicit pro-rata share as a decimal fraction (0.16 = 16%).
   * When null, the engine uses leasedRsf / building.totalRsf.
   */
  proRataShare: number | null;
  occupancyStart: string;
  occupancyEnd: string;
  expenseStructure: ExpenseStructure;
  /** Building-level base-year operating expenses, dollars. Used when BASE_YEAR. */
  baseYearAmount: number | null;
  expenseStopAmount: number | null;
  expenseStopUnit: ExpenseStopUnit | null;
  capMode: CapMode;
  /** Cap rate as a decimal (0.05 = 5%). */
  capRate: number | null;
  /** Tenant-applicable prior-year controllable CAM pool, building-level dollars. */
  priorYearControllable: number | null;
  /** Tenant-applicable base-year controllable CAM pool, building-level dollars. */
  baseYearControllable: number | null;
  capBaseYear: number | null;
  exclusions: string[];
  grossUpEnabled: boolean;
  /** Gross-up threshold as a percent (e.g. 95 for 95%). */
  grossUpThresholdPct: number;
  /** Admin fee as a decimal (0.04 = 4%). */
  adminFeePct: number;
  adminFeeBase: AdminFeeBase;
  estimatedPayments: number;
}

export interface LineAdjustment {
  lineId: string;
  account: string;
  description: string;
  category: string;
  originalAmount: number;
  excluded: boolean;
  exclusionReason: string | null;
  includedAmount: number;
  variable: boolean;
  controllable: boolean;
  adminClass: AdminClass;
  grossUpApplied: boolean;
  grossUpFactor: number;
  adjustedAmount: number;
}

export interface CapResult {
  mode: CapMode;
  applied: boolean;
  rate: number | null;
  referenceAmount: number | null;
  yearsElapsed: number | null;
  ceiling: number | null;
  actualControllable: number;
  cappedControllable: number;
  reduction: number;
}

export interface TenantReconciliation {
  tenantId: string;
  tenantName: string;
  suite: string;
  leasedRsf: number;
  proRataShare: number;
  proRataSource: "override" | "rsf";
  occupiedDays: number;
  totalDays: number;
  prorationFactor: number;
  lines: LineAdjustment[];
  excludedTotal: number;
  includedTotal: number;
  grossUpApplied: boolean;
  grossUpFactor: number;
  adjustedTotal: number;
  controllableActual: number;
  nonControllable: number;
  cap: CapResult;
  controllableAfterCap: number;
  adminFeeBaseAmount: number;
  adminFee: number;
  recoverableBeforeStop: number;
  stopDeduction: number;
  stopDeductionNote: string;
  recoverableAfterStop: number;
  tenantShareBeforeProration: number;
  tenantShareAfterProration: number;
  estimatedPayments: number;
  /** Positive = balance due from tenant. Negative = credit/refund due to tenant. */
  netTrueUp: number;
  outcome: "BALANCE_DUE" | "CREDIT_DUE" | "SETTLED";
}

export interface BuildingReconciliation {
  building: BuildingSetup;
  totalDays: number;
  tenants: TenantReconciliation[];
  totalBalanceDue: number;
  totalCreditsDue: number;
  netReceivable: number;
}

export class EngineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EngineError";
  }
}

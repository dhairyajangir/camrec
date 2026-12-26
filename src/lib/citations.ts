import type {
  AdminFeeBase,
  CapMode,
  ExpenseStopUnit,
  ExpenseStructure,
} from "@/engine/types";

export interface Citation {
  page: number;
  clauseRef: string;
  quote: string;
}

export interface ExtractedField<T> {
  value: T;
  citation: Citation | null;
}

export interface ExtractedLease {
  tenantName: ExtractedField<string>;
  suite: ExtractedField<string>;
  leasedRsf: ExtractedField<number>;
  /** Percent, e.g. 12.973. Null means calculate from RSF / building RSF. */
  proRataSharePct: ExtractedField<number | null>;
  occupancyStart: ExtractedField<string>;
  occupancyEnd: ExtractedField<string>;
  expenseStructure: ExtractedField<ExpenseStructure>;
  baseYearAmount: ExtractedField<number | null>;
  expenseStopAmount: ExtractedField<number | null>;
  expenseStopUnit: ExtractedField<ExpenseStopUnit | null>;
  capMode: ExtractedField<CapMode>;
  /** Cap rate as a percent, e.g. 5 for 5%. */
  capRatePct: ExtractedField<number | null>;
  priorYearControllable: ExtractedField<number | null>;
  baseYearControllable: ExtractedField<number | null>;
  capBaseYear: ExtractedField<number | null>;
  exclusions: ExtractedField<string[]>;
  grossUpEnabled: ExtractedField<boolean>;
  grossUpThresholdPct: ExtractedField<number>;
  adminFeePct: ExtractedField<number>;
  adminFeeBase: ExtractedField<AdminFeeBase>;
}

export type ExtractionMethod = "regex" | "openai" | "anthropic" | "deepseek" | "regex-fallback";

export interface PdfPageText {
  page: number;
  text: string;
}

export function cited<T>(value: T, citation: Citation | null): ExtractedField<T> {
  return { value, citation };
}

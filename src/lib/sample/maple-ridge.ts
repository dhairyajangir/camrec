import type { AdminFeeBase, CapMode, ExpenseStopUnit, ExpenseStructure, GlLine } from "@/engine/types";

export interface SampleTenant {
  tenantId: string;
  tenantName: string;
  suite: string;
  leasedRsf: number;
  commencement: string;
  expiration: string;
  expenseStructure: ExpenseStructure;
  baseYearAmount: number | null;
  expenseStopAmount: number | null;
  expenseStopUnit: ExpenseStopUnit | null;
  capMode: CapMode;
  capRatePct: number | null;
  priorYearControllable: number | null;
  baseYearControllable: number | null;
  capBaseYear: number | null;
  exclusions: string[];
  grossUpEnabled: boolean;
  grossUpThresholdPct: number;
  adminFeePct: number;
  adminFeeBase: AdminFeeBase;
  estimatedPayments: number;
  fileName: string;
}

export const SAMPLE_BUILDING = {
  name: "Maple Ridge Plaza",
  address: "1840 West Maple Ridge Road, Fort Collins, CO 80526",
  totalRsf: 18500,
  periodStart: "2025-01-01",
  periodEnd: "2025-12-31",
  actualOccupancyPct: 88,
};

export const SAMPLE_GL: GlLine[] = [
  { id: "gl-1", account: "6100 Janitorial", description: "Contract janitorial — common areas", amount: 28640.0, controllable: true, variable: true, category: "CAM", exclusionTags: [], adminClass: "OTHER" },
  { id: "gl-2", account: "6110 Landscaping", description: "Grounds and seasonal plantings", amount: 14220.5, controllable: true, variable: true, category: "CAM", exclusionTags: [], adminClass: "OTHER" },
  { id: "gl-3", account: "6120 Snow Removal", description: "Plowing and ice melt", amount: 9840.0, controllable: true, variable: true, category: "CAM", exclusionTags: [], adminClass: "OTHER" },
  { id: "gl-4", account: "6200 Utilities", description: "Common-area electric and water", amount: 22115.75, controllable: false, variable: true, category: "Utilities", exclusionTags: [], adminClass: "OTHER" },
  { id: "gl-5", account: "6300 Repairs", description: "CAM repairs and maintenance", amount: 18750.0, controllable: true, variable: false, category: "CAM", exclusionTags: [], adminClass: "OTHER" },
  { id: "gl-6", account: "6400 Insurance", description: "Property insurance premium", amount: 16480.0, controllable: false, variable: false, category: "Insurance", exclusionTags: [], adminClass: "INSURANCE" },
  { id: "gl-7", account: "6500 Real Estate Taxes", description: "County real estate taxes", amount: 41220.0, controllable: false, variable: false, category: "Taxes", exclusionTags: [], adminClass: "TAX" },
  { id: "gl-8", account: "6600 Contract Management", description: "Third-party property management", amount: 14400.0, controllable: true, variable: false, category: "CAM", exclusionTags: [], adminClass: "OTHER" },
  { id: "gl-9", account: "6700 Security", description: "Evening patrol and lighting checks", amount: 9600.0, controllable: true, variable: true, category: "CAM", exclusionTags: [], adminClass: "OTHER" },
  { id: "gl-10", account: "6800 Trash Removal", description: "Dumpster service", amount: 7320.0, controllable: true, variable: true, category: "CAM", exclusionTags: [], adminClass: "OTHER" },
  { id: "gl-11", account: "6850 Parking Lot Sweeping", description: "Lot sweeping contract", amount: 4180.25, controllable: true, variable: true, category: "CAM", exclusionTags: [], adminClass: "OTHER" },
  { id: "gl-12", account: "6900 Capital Expenditures", description: "HVAC replacement — Suite 110 rooftop unit", amount: 18500.0, controllable: true, variable: false, category: "Capital Expenditures", exclusionTags: ["Capital Expenditures"], adminClass: "OTHER" },
  { id: "gl-13", account: "6910 Roof Replacement", description: "Partial roof replacement", amount: 24000.0, controllable: false, variable: false, category: "Roof Replacement", exclusionTags: ["Roof Replacement"], adminClass: "OTHER" },
  { id: "gl-14", account: "7000 Leasing Commissions", description: "Commission on Suite 150 listing", amount: 8500.0, controllable: false, variable: false, category: "Leasing Commissions", exclusionTags: ["Leasing Commissions"], adminClass: "OTHER" },
];

export const SAMPLE_TENANTS: SampleTenant[] = [
  {
    tenantId: "harbor",
    tenantName: "Harbor & Pine Dental PLLC",
    suite: "100",
    leasedRsf: 2400,
    commencement: "2023-01-01",
    expiration: "2027-12-31",
    expenseStructure: "NNN",
    baseYearAmount: null,
    expenseStopAmount: null,
    expenseStopUnit: null,
    capMode: "NON_CUMULATIVE",
    capRatePct: 5,
    priorYearControllable: 98000,
    baseYearControllable: null,
    capBaseYear: null,
    exclusions: ["Capital Expenditures", "Roof Replacement", "Leasing Commissions"],
    grossUpEnabled: true,
    grossUpThresholdPct: 95,
    adminFeePct: 4,
    adminFeeBase: "ALL_CAM",
    estimatedPayments: 18600,
    fileName: "harbor-pine-dental-lease.pdf",
  },
  {
    tenantId: "northline",
    tenantName: "Northline Hardware",
    suite: "110",
    leasedRsf: 4800,
    commencement: "2022-06-01",
    expiration: "2028-05-31",
    expenseStructure: "BASE_YEAR",
    baseYearAmount: 148500,
    expenseStopAmount: null,
    expenseStopUnit: null,
    capMode: "CUMULATIVE",
    capRatePct: 4,
    priorYearControllable: null,
    baseYearControllable: 92000,
    capBaseYear: 2022,
    exclusions: ["Capital Expenditures", "Roof Replacement", "Leasing Commissions"],
    grossUpEnabled: false,
    grossUpThresholdPct: 95,
    adminFeePct: 3,
    adminFeeBase: "CONTROLLABLE_ONLY",
    estimatedPayments: 8200,
    fileName: "northline-hardware-lease.pdf",
  },
  {
    tenantId: "saffron",
    tenantName: "Saffron Table LLC",
    suite: "120",
    leasedRsf: 3200,
    commencement: "2025-03-01",
    expiration: "2030-02-28",
    expenseStructure: "EXPENSE_STOP",
    baseYearAmount: null,
    expenseStopAmount: 8.5,
    expenseStopUnit: "PER_SF",
    capMode: "NONE",
    capRatePct: null,
    priorYearControllable: null,
    baseYearControllable: null,
    capBaseYear: null,
    exclusions: ["Capital Expenditures", "Roof Replacement"],
    grossUpEnabled: true,
    grossUpThresholdPct: 95,
    adminFeePct: 5,
    adminFeeBase: "EXCLUDING_TAXES_INSURANCE",
    estimatedPayments: 6400,
    fileName: "saffron-table-lease.pdf",
  },
  {
    tenantId: "brightpath",
    tenantName: "BrightPath Tutoring LLC",
    suite: "130",
    leasedRsf: 1600,
    commencement: "2024-08-01",
    expiration: "2027-07-31",
    expenseStructure: "NNN",
    baseYearAmount: null,
    expenseStopAmount: null,
    expenseStopUnit: null,
    capMode: "NONE",
    capRatePct: null,
    priorYearControllable: null,
    baseYearControllable: null,
    capBaseYear: null,
    exclusions: ["Capital Expenditures"],
    grossUpEnabled: false,
    grossUpThresholdPct: 95,
    adminFeePct: 4,
    adminFeeBase: "ALL_CAM",
    estimatedPayments: 21450,
    fileName: "brightpath-tutoring-lease.pdf",
  },
  {
    tenantId: "cedar",
    tenantName: "Cedar & Oak Outfitters",
    suite: "140",
    leasedRsf: 3700,
    commencement: "2021-04-01",
    expiration: "2026-03-31",
    expenseStructure: "BASE_YEAR",
    baseYearAmount: 151200,
    expenseStopAmount: null,
    expenseStopUnit: null,
    capMode: "NON_CUMULATIVE",
    capRatePct: 6,
    priorYearControllable: 101500,
    baseYearControllable: null,
    capBaseYear: null,
    exclusions: ["Capital Expenditures", "Roof Replacement", "Leasing Commissions"],
    grossUpEnabled: true,
    grossUpThresholdPct: 95,
    adminFeePct: 4,
    adminFeeBase: "EXCLUDING_TAXES_INSURANCE",
    estimatedPayments: 7100,
    fileName: "cedar-oak-outfitters-lease.pdf",
  },
];

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function formatLongDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

export function formatUsdPlain(amount: number): string {
  return amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function structureSentence(tenant: SampleTenant): string {
  if (tenant.expenseStructure === "NNN") {
    return "Section 4.02 Expense Structure. This Lease is a triple-net (NNN) lease. Tenant shall pay Tenant's Pro Rata Share of Operating Expenses without a base year or expense stop.";
  }
  if (tenant.expenseStructure === "BASE_YEAR") {
    return `Section 4.02 Expense Structure. This Lease is a Base Year lease. The Base Year Operating Expenses are $${formatUsdPlain(tenant.baseYearAmount ?? 0)}. Tenant shall pay Tenant's Pro Rata Share of Operating Expenses in excess of the Base Year Operating Expenses.`;
  }
  if (tenant.expenseStopUnit === "PER_SF") {
    return `Section 4.02 Expense Structure. This Lease uses an Expense Stop of $${formatUsdPlain(tenant.expenseStopAmount ?? 0)} per rentable square foot. Tenant shall pay Tenant's Pro Rata Share of Operating Expenses in excess of the Expense Stop.`;
  }
  return `Section 4.02 Expense Structure. This Lease uses a fixed Expense Stop of $${formatUsdPlain(tenant.expenseStopAmount ?? 0)}. Tenant shall pay Tenant's Pro Rata Share of Operating Expenses in excess of the Expense Stop.`;
}

function capSentence(tenant: SampleTenant): string {
  if (tenant.capMode === "NONE") {
    return "Section 4.03 Controllable CAM Cap. There is no cap on Controllable CAM. Cap Mode: NONE.";
  }
  if (tenant.capMode === "NON_CUMULATIVE") {
    return `Section 4.03 Controllable CAM Cap. Controllable CAM shall not increase by more than ${tenant.capRatePct} percent (${tenant.capRatePct}%) over the prior year's Controllable CAM. This cap is non-cumulative. Prior Year Controllable CAM is $${formatUsdPlain(tenant.priorYearControllable ?? 0)}.`;
  }
  return `Section 4.03 Controllable CAM Cap. Controllable CAM shall not exceed the Base Year Controllable CAM increased by ${tenant.capRatePct} percent (${tenant.capRatePct}%) per year, compounded. This cap is cumulative. Base Year Controllable CAM is $${formatUsdPlain(tenant.baseYearControllable ?? 0)}. Cap Base Year is ${tenant.capBaseYear}.`;
}

function grossUpSentence(tenant: SampleTenant): string {
  if (!tenant.grossUpEnabled) {
    return "Section 4.04 Gross-Up. Gross-up is not applicable. Gross-Up Enabled: No.";
  }
  return `Section 4.04 Gross-Up. If actual average occupancy of the Building is less than ${tenant.grossUpThresholdPct} percent (${tenant.grossUpThresholdPct}%), Variable Operating Expenses shall be grossed up to ${tenant.grossUpThresholdPct} percent occupancy. Gross-Up Enabled: Yes.`;
}

function adminSentence(tenant: SampleTenant): string {
  const baseLabel =
    tenant.adminFeeBase === "ALL_CAM"
      ? "all CAM"
      : tenant.adminFeeBase === "CONTROLLABLE_ONLY"
        ? "controllable CAM only"
        : "CAM excluding taxes and insurance";
  return `Section 4.05 Administrative Fee. Landlord may charge an administrative fee of ${tenant.adminFeePct} percent (${tenant.adminFeePct}%) of ${baseLabel}.`;
}

function exclusionSentence(tenant: SampleTenant): string {
  if (tenant.exclusions.length === 0) {
    return "Section 4.06 Exclusions. There are no negotiated exclusions.";
  }
  return `Section 4.06 Exclusions. Operating Expenses shall exclude the following: ${tenant.exclusions.join("; ")}.`;
}

/** Four-page lease text. Page numbers are 1-based and stable for citations. */
export function sampleLeasePages(tenant: SampleTenant): string[] {
  const sharePct = ((tenant.leasedRsf / SAMPLE_BUILDING.totalRsf) * 100).toFixed(4);
  return [
    [
      "COMMERCIAL LEASE AGREEMENT",
      SAMPLE_BUILDING.name,
      SAMPLE_BUILDING.address,
      "",
      `Section 1.01 Tenant. The Tenant under this Lease is ${tenant.tenantName}.`,
      `Section 1.02 Premises. The Premises are Suite ${tenant.suite}, containing ${tenant.leasedRsf.toLocaleString("en-US")} rentable square feet.`,
      `Section 1.03 Building. The Building contains ${SAMPLE_BUILDING.totalRsf.toLocaleString("en-US")} rentable square feet.`,
      "Landlord: Maple Ridge Holdings LLC.",
    ].join("\n"),
    [
      "ARTICLE 2 — TERM",
      "",
      `Section 2.01 Commencement. The Commencement Date is ${formatLongDate(tenant.commencement)}.`,
      `Section 2.02 Expiration. The Expiration Date is ${formatLongDate(tenant.expiration)}.`,
      "Section 2.03 Possession. Tenant shall occupy the Premises continuously during the Term, subject to the Commencement Date and Expiration Date.",
    ].join("\n"),
    [
      "ARTICLE 4 — OPERATING EXPENSES",
      "",
      `Section 4.01 Pro Rata Share. Tenant's Pro Rata Share is ${sharePct} percent, equal to the Premises rentable square footage divided by the Building rentable square footage.`,
      structureSentence(tenant),
      capSentence(tenant),
    ].join("\n"),
    [
      "ARTICLE 4 — OPERATING EXPENSES (CONTINUED)",
      "",
      grossUpSentence(tenant),
      adminSentence(tenant),
      exclusionSentence(tenant),
      "",
      "IN WITNESS WHEREOF, the parties have executed this Lease.",
    ].join("\n"),
  ];
}

export function sampleGlCsv(): string {
  const rows = [
    "Account,Description,Amount",
    ...SAMPLE_GL.map(
      (line) => `${line.account},"${line.description}","${formatUsdPlain(line.amount)}"`,
    ),
    `Total Expense,,"${formatUsdPlain(SAMPLE_GL.reduce((sum, line) => sum + line.amount, 0))}"`,
  ];
  return rows.join("\n") + "\n";
}

export function samplePaymentsCsv(): string {
  const rows = [
    "Tenant,Suite,Annual Estimated CAM Paid",
    ...SAMPLE_TENANTS.map(
      (tenant) => `${tenant.tenantName},${tenant.suite},${tenant.estimatedPayments.toFixed(2)}`,
    ),
  ];
  return rows.join("\n") + "\n";
}

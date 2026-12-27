import type {
  AdminFeeBase,
  CapMode,
  ExpenseStopUnit,
  ExpenseStructure,
} from "@/engine/types";
import { cited, type Citation, type ExtractedLease, type PdfPageText } from "../citations";

const MONTHS: Record<string, string> = {
  january: "01",
  february: "02",
  march: "03",
  april: "04",
  may: "05",
  june: "06",
  july: "07",
  august: "08",
  september: "09",
  october: "10",
  november: "11",
  december: "12",
};

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function findOnPages(
  pages: PdfPageText[],
  pattern: RegExp,
): { match: RegExpMatchArray; page: number; quote: string } | null {
  for (const page of pages) {
    const flat = collapse(page.text);
    const match = flat.match(pattern);
    if (match) {
      const quote = match[0].slice(0, 280);
      return { match, page: page.page, quote };
    }
  }
  return null;
}

function citationFrom(
  found: { page: number; quote: string } | null,
  clauseRef: string,
): Citation | null {
  if (!found) return null;
  return { page: found.page, clauseRef, quote: found.quote };
}

function parseLongDate(value: string): string | null {
  const iso = value.match(/^(\d{4}-\d{2}-\d{2})$/);
  if (iso) return iso[1];
  const long = value.match(
    /^(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s+(\d{4})$/i,
  );
  if (!long) return null;
  const month = MONTHS[long[1].toLowerCase()];
  const day = long[2].padStart(2, "0");
  return `${long[3]}-${month}-${day}`;
}

function parseNumber(value: string): number {
  return Number(value.replace(/,/g, ""));
}

function clauseRefFrom(quote: string, fallback: string): string {
  const match = quote.match(/Section\s+\d+\.\d+/i);
  return match ? match[0] : fallback;
}

export function extractLeaseWithRegex(pages: PdfPageText[]): ExtractedLease {
  const tenant = findOnPages(
    pages,
    /(?:Tenant under this Lease is|Tenant Name:|Tenant:)\s*([A-Z0-9][^.]{1,80}?)\./i,
  );
  const suite = findOnPages(pages, /Suite\s+([A-Za-z0-9-]+)/i);
  const rsf = findOnPages(
    pages,
    /(?:containing|Premises are)\s+([\d,]+)\s+rentable square feet|([\d,]+)\s+rentable square feet/i,
  );
  const commencement = findOnPages(
    pages,
    /Commencement Date is\s+([A-Za-z]+\s+\d{1,2},\s+\d{4}|\d{4}-\d{2}-\d{2})/i,
  );
  const expiration = findOnPages(
    pages,
    /Expiration Date is\s+([A-Za-z]+\s+\d{1,2},\s+\d{4}|\d{4}-\d{2}-\d{2})/i,
  );
  const share = findOnPages(pages, /Pro Rata Share is\s+([\d.]+)\s*percent/i);
  const structure = findOnPages(
    pages,
    /(?:triple-net \(NNN\)|Base Year lease|Expense Stop of \$[\d,.]+(?: per rentable square foot)?|fixed Expense Stop)/i,
  );
  const baseYear = findOnPages(
    pages,
    /Base Year Operating Expenses are \$([\d,]+\.\d{2})/i,
  );
  const stopPerSf = findOnPages(
    pages,
    /Expense Stop of \$([\d,]+\.\d{2}) per rentable square foot/i,
  );
  const stopFixed = findOnPages(pages, /fixed Expense Stop of \$([\d,]+\.\d{2})/i);
  const capNone = findOnPages(pages, /no cap on Controllable CAM|Cap Mode:\s*NONE/i);
  const capNonCum = findOnPages(
    pages,
    /(?:shall not increase by more than|non-cumulative)[^.]{0,160}?(\d+(?:\.\d+)?)\s*percent/i,
  );
  const capCum = findOnPages(
    pages,
    /(?:compounded|cumulative)[^.]{0,200}?(\d+(?:\.\d+)?)\s*percent|(\d+(?:\.\d+)?)\s*percent[^.]{0,80}compounded/i,
  );
  const capRate = findOnPages(
    pages,
    /(?:increase by more than|increased by)\s+(\d+(?:\.\d+)?)\s*percent/i,
  );
  const priorYear = findOnPages(
    pages,
    /Prior Year Controllable CAM is \$([\d,]+\.\d{2})/i,
  );
  const baseYearCtrl = findOnPages(
    pages,
    /Base Year Controllable CAM is \$([\d,]+\.\d{2})/i,
  );
  const capBaseYear = findOnPages(pages, /Cap Base Year is\s+(\d{4})/i);
  const grossNo = findOnPages(pages, /Gross-up is not applicable|Gross-Up Enabled:\s*No/i);
  const grossYes = findOnPages(
    pages,
    /grossed up to\s+(\d+(?:\.\d+)?)\s*percent|less than\s+(\d+(?:\.\d+)?)\s*percent/i,
  );
  const admin = findOnPages(
    pages,
    /administrative fee of\s+(\d+(?:\.\d+)?)\s*percent[^.]{0,80}?(all CAM|controllable CAM only|CAM excluding taxes and insurance)/i,
  );
  const exclusions = findOnPages(
    pages,
    /shall exclude the following:\s*([^.]+)\./i,
  );

  let expenseStructure: ExpenseStructure = "NNN";
  if (structure?.match[0].toLowerCase().includes("base year")) expenseStructure = "BASE_YEAR";
  if (structure?.match[0].toLowerCase().includes("expense stop")) expenseStructure = "EXPENSE_STOP";

  let expenseStopUnit: ExpenseStopUnit | null = null;
  let expenseStopAmount: number | null = null;
  if (stopPerSf) {
    expenseStopUnit = "PER_SF";
    expenseStopAmount = parseNumber(stopPerSf.match[1]);
  } else if (stopFixed) {
    expenseStopUnit = "FIXED";
    expenseStopAmount = parseNumber(stopFixed.match[1]);
  }

  const allText = collapse(pages.map((page) => page.text).join(" "));
  let capMode: CapMode = "NONE";
  if (/this cap is non-cumulative/i.test(allText)) {
    capMode = "NON_CUMULATIVE";
  } else if (/this cap is cumulative/i.test(allText)) {
    capMode = "CUMULATIVE";
  } else if (capNone) {
    capMode = "NONE";
  }

  let adminFeeBase: AdminFeeBase = "ALL_CAM";
  const adminBaseText = admin?.match[2]?.toLowerCase() ?? "";
  if (adminBaseText.includes("controllable")) adminFeeBase = "CONTROLLABLE_ONLY";
  if (adminBaseText.includes("excluding taxes")) adminFeeBase = "EXCLUDING_TAXES_INSURANCE";

  const exclusionList = exclusions
    ? exclusions.match[1]
        .split(/;|,/)
        .map((item) => item.replace(/\s+/g, " ").trim())
        .filter(Boolean)
    : [];

  const rsfValue = rsf ? parseNumber(rsf.match[1] || rsf.match[2]) : 0;
  const commencementIso = commencement ? parseLongDate(commencement.match[1]) : null;
  const expirationIso = expiration ? parseLongDate(expiration.match[1]) : null;
  const grossThreshold = grossYes
    ? Number(grossYes.match[1] || grossYes.match[2])
    : 95;

  const capFound = capMode === "NONE" ? capNone : capMode === "CUMULATIVE" ? capCum ?? capRate : capNonCum ?? capRate;

  return {
    tenantName: cited(tenant?.match[1].trim() ?? "", citationFrom(tenant, clauseRefFrom(tenant?.quote ?? "", "Section 1.01"))),
    suite: cited(suite?.match[1] ?? "", citationFrom(suite, "Section 1.02")),
    leasedRsf: cited(rsfValue, citationFrom(rsf, "Section 1.02")),
    proRataSharePct: cited(
      share ? Number(share.match[1]) : null,
      citationFrom(share, "Section 4.01"),
    ),
    occupancyStart: cited(
      commencementIso ?? "",
      citationFrom(commencement, "Section 2.01"),
    ),
    occupancyEnd: cited(expirationIso ?? "", citationFrom(expiration, "Section 2.02")),
    expenseStructure: cited(
      expenseStructure,
      citationFrom(structure, "Section 4.02"),
    ),
    baseYearAmount: cited(
      baseYear ? parseNumber(baseYear.match[1]) : null,
      citationFrom(baseYear, "Section 4.02"),
    ),
    expenseStopAmount: cited(
      expenseStopAmount,
      citationFrom(stopPerSf ?? stopFixed, "Section 4.02"),
    ),
    expenseStopUnit: cited(
      expenseStopUnit,
      citationFrom(stopPerSf ?? stopFixed, "Section 4.02"),
    ),
    capMode: cited(capMode, citationFrom(capFound, "Section 4.03")),
    capRatePct: cited(
      capMode === "NONE" ? null : capRate ? Number(capRate.match[1]) : null,
      citationFrom(capRate, "Section 4.03"),
    ),
    priorYearControllable: cited(
      priorYear ? parseNumber(priorYear.match[1]) : null,
      citationFrom(priorYear, "Section 4.03"),
    ),
    baseYearControllable: cited(
      baseYearCtrl ? parseNumber(baseYearCtrl.match[1]) : null,
      citationFrom(baseYearCtrl, "Section 4.03"),
    ),
    capBaseYear: cited(
      capBaseYear ? Number(capBaseYear.match[1]) : null,
      citationFrom(capBaseYear, "Section 4.03"),
    ),
    exclusions: cited(exclusionList, citationFrom(exclusions, "Section 4.06")),
    grossUpEnabled: cited(!grossNo && Boolean(grossYes), citationFrom(grossNo ?? grossYes, "Section 4.04")),
    grossUpThresholdPct: cited(grossThreshold, citationFrom(grossYes ?? grossNo, "Section 4.04")),
    adminFeePct: cited(admin ? Number(admin.match[1]) : 0, citationFrom(admin, "Section 4.05")),
    adminFeeBase: cited(adminFeeBase, citationFrom(admin, "Section 4.05")),
  };
}

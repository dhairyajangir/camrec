import type { AdminClass, GlLine } from "@/engine/types";

export interface ParsedTable {
  headers: string[];
  rows: string[][];
}

export interface ColumnMapping {
  account: number;
  description: number;
  amount: number;
}

export interface TenantPaymentRow {
  id: string;
  tenantName: string;
  suite: string;
  amount: number;
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseCsv(text: string): ParsedTable {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0);
  if (lines.length === 0) return { headers: [], rows: [] };

  const parsed = lines.map(splitCsvLine);
  const headerIndex = parsed.findIndex((row) =>
    row.some((cell) => /account|tenant|amount|total|description|name/i.test(cell)),
  );
  const start = headerIndex >= 0 ? headerIndex : 0;
  const headers = parsed[start].map((header, index) => header || `Column ${index + 1}`);
  const rows = parsed.slice(start + 1).filter((row) => row.some((cell) => cell.length > 0));
  return { headers, rows };
}

export function parseMoney(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const negative = /^\(.*\)$/.test(trimmed) || trimmed.startsWith("-");
  const cleaned = trimmed.replace(/[$,()\s]/g, "").replace(/^-/, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return null;
  return negative ? -value : value;
}

export function guessGlMapping(table: ParsedTable): ColumnMapping {
  const headers = table.headers.map((header) => header.toLowerCase());
  let account = headers.findIndex((header) => /account|acct|gl/.test(header));
  let description = headers.findIndex((header) => /desc|memo|name|detail/.test(header));
  let amount = headers.findIndex((header) => /amount|total|balance|debit/.test(header));

  if (account < 0) account = 0;
  if (description < 0) description = Math.min(1, Math.max(headers.length - 1, 0));
  if (amount < 0) {
    amount = headers.length - 1;
    for (let col = headers.length - 1; col >= 0; col -= 1) {
      const numericCount = table.rows.filter((row) => parseMoney(row[col] ?? "") != null).length;
      if (numericCount >= Math.max(1, Math.floor(table.rows.length / 2))) {
        amount = col;
        break;
      }
    }
  }
  if (description === account || description === amount) {
    description = account;
  }
  return { account, description, amount };
}

export function classifyGlLine(account: string, description: string): {
  controllable: boolean;
  variable: boolean;
  category: string;
  exclusionTags: string[];
  adminClass: AdminClass;
} {
  const text = `${account} ${description}`.toLowerCase();
  if (/capital|capex|hvac replacement|improvement/.test(text)) {
    return {
      controllable: true,
      variable: false,
      category: "Capital Expenditures",
      exclusionTags: ["Capital Expenditures"],
      adminClass: "OTHER",
    };
  }
  if (/roof/.test(text)) {
    return {
      controllable: false,
      variable: false,
      category: "Roof Replacement",
      exclusionTags: ["Roof Replacement"],
      adminClass: "OTHER",
    };
  }
  if (/leasing commission|commission/.test(text)) {
    return {
      controllable: false,
      variable: false,
      category: "Leasing Commissions",
      exclusionTags: ["Leasing Commissions"],
      adminClass: "OTHER",
    };
  }
  if (/tax/.test(text)) {
    return {
      controllable: false,
      variable: false,
      category: "Taxes",
      exclusionTags: [],
      adminClass: "TAX",
    };
  }
  if (/insurance/.test(text)) {
    return {
      controllable: false,
      variable: false,
      category: "Insurance",
      exclusionTags: [],
      adminClass: "INSURANCE",
    };
  }
  if (/utilit|electric|gas|water|sewer/.test(text)) {
    return {
      controllable: false,
      variable: true,
      category: "Utilities",
      exclusionTags: [],
      adminClass: "OTHER",
    };
  }
  const variable = /janitor|landscap|snow|trash|security|sweep|porter/.test(text);
  return {
    controllable: true,
    variable,
    category: "CAM",
    exclusionTags: [],
    adminClass: "OTHER",
  };
}

function isTotalRow(account: string, description: string): boolean {
  const text = `${account} ${description}`.toLowerCase();
  return /^(total|net)\b/.test(account.toLowerCase()) || /^total\b/.test(text);
}

export function glLinesFromTable(table: ParsedTable, mapping: ColumnMapping): GlLine[] {
  const lines: GlLine[] = [];
  table.rows.forEach((row, index) => {
    const account = (row[mapping.account] ?? "").trim();
    const description = (row[mapping.description] ?? "").trim() || account;
    const amount = parseMoney(row[mapping.amount] ?? "");
    if (amount == null) return;
    if (!account && !description) return;
    if (isTotalRow(account, description)) return;
    const classified = classifyGlLine(account, description);
    lines.push({
      id: `gl-${index + 1}`,
      account: account || description,
      description,
      amount,
      ...classified,
    });
  });
  return lines;
}

export function guessPaymentMapping(table: ParsedTable): {
  tenant: number;
  suite: number;
  amount: number;
} {
  const headers = table.headers.map((header) => header.toLowerCase());
  let tenant = headers.findIndex((header) => /tenant|name/.test(header));
  const suite = headers.findIndex((header) => /suite|unit/.test(header));
  let amount = headers.findIndex((header) => /amount|paid|estimate|cam|total/.test(header));
  if (tenant < 0) tenant = 0;
  if (amount < 0) amount = Math.max(headers.length - 1, 0);
  return { tenant, suite, amount };
}

export function paymentsFromTable(
  table: ParsedTable,
  mapping: { tenant: number; suite: number; amount: number },
): TenantPaymentRow[] {
  const grouped = new Map<string, TenantPaymentRow>();
  table.rows.forEach((row, index) => {
    const tenantName = (row[mapping.tenant] ?? "").trim();
    const suite = mapping.suite >= 0 ? (row[mapping.suite] ?? "").trim() : "";
    const amount = parseMoney(row[mapping.amount] ?? "");
    if (!tenantName || amount == null) return;
    if (/^total\b/i.test(tenantName)) return;
    const key = `${tenantName.toLowerCase()}|${suite.toLowerCase()}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.amount = Math.round((existing.amount + amount) * 100) / 100;
    } else {
      grouped.set(key, {
        id: `pay-${index + 1}`,
        tenantName,
        suite,
        amount,
      });
    }
  });
  return [...grouped.values()];
}

export function normalizeName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

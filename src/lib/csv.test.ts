import { describe, expect, it } from "vitest";
import {
  classifyGlLine,
  glLinesFromTable,
  guessGlMapping,
  parseCsv,
  parseMoney,
  paymentsFromTable,
  guessPaymentMapping,
} from "./csv";

describe("csv parsing", () => {
  it("parses quoted QuickBooks-style amounts", () => {
    expect(parseMoney("$28,640.00")).toBe(28640);
    expect(parseMoney("(1,200.50)")).toBe(-1200.5);
    expect(parseMoney("")).toBeNull();
  });

  it("maps a QuickBooks P&L export and drops total rows", () => {
    const csv = `Maple Ridge Plaza
Profit and Loss
January through December 2025

,Total
Expense
6100 Janitorial,"28,640.00"
6500 Real Estate Taxes,"41,220.00"
Total Expense,"69,860.00"
`;
    const table = parseCsv(csv);
    const mapping = guessGlMapping(table);
    const lines = glLinesFromTable(table, mapping);
    expect(lines.length).toBe(2);
    expect(lines[0].amount).toBe(28640);
    expect(lines[0].variable).toBe(true);
    expect(lines[1].adminClass).toBe("TAX");
  });

  it("classifies capital, roof, and commissions as exclusion categories", () => {
    expect(classifyGlLine("6110 Landscaping", "6110 Landscaping").variable).toBe(true);
    expect(classifyGlLine("6900", "HVAC replacement").category).toBe("Capital Expenditures");
    expect(classifyGlLine("6910", "Roof Replacement").exclusionTags).toContain("Roof Replacement");
    expect(classifyGlLine("7000", "Leasing Commissions").category).toBe("Leasing Commissions");
  });

  it("sums monthly tenant payments", () => {
    const csv = `Tenant,Suite,Month,Amount
Harbor Dental,100,2025-01,1000.00
Harbor Dental,100,2025-02,1000.00
Northline,110,2025-01,2500.00
`;
    const table = parseCsv(csv);
    const rows = paymentsFromTable(table, guessPaymentMapping(table));
    const harbor = rows.find((row) => row.tenantName === "Harbor Dental");
    expect(harbor?.amount).toBe(2000);
    expect(rows).toHaveLength(2);
  });
});

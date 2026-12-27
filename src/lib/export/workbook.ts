import ExcelJS from "exceljs";
import { reconcileBuilding } from "@/engine/reconcile";
import type { BuildingReconciliation, TenantReconciliation } from "@/engine/types";
import type { ExportPayload } from "./payload";

const MAX_EXCLUSIONS = 8;

function sheetSafe(name: string): string {
  return name.replace(/[\\/?*[\]:]/g, " ").replace(/\s+/g, " ").trim();
}

export function tenantSheetName(index: number, tenantName: string): string {
  const prefix = `T${index + 1} `;
  const room = 31 - prefix.length;
  return sheetSafe(`${prefix}${tenantName}`).slice(0, prefix.length + room);
}

function colLetter(index: number): string {
  let n = index;
  let label = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    label = String.fromCharCode(65 + rem) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

function setFormula(
  cell: ExcelJS.Cell,
  formula: string,
  result: string | number | boolean,
): void {
  cell.value = { formula, result };
}

function money(cell: ExcelJS.Cell): void {
  cell.numFmt = '"$"#,##0.00';
}

function headerRow(sheet: ExcelJS.Worksheet, row: number, labels: string[]): void {
  labels.forEach((label, index) => {
    const cell = sheet.getCell(row, index + 1);
    cell.value = label;
    cell.font = { bold: true, color: { argb: "FF1C2430" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFE7EFEA" },
    };
  });
}

export async function buildWorkbook(payload: ExportPayload): Promise<Buffer> {
  const reconciliation = reconcileBuilding(
    payload.building,
    payload.glLines,
    payload.tenants.map((tenant) => tenant.lease),
  );

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "CamRec";
  workbook.created = new Date();
  workbook.calcProperties.fullCalcOnLoad = true;

  const summary = workbook.addWorksheet("Summary");
  const gl = workbook.addWorksheet("GL Expenses");
  const leases = workbook.addWorksheet("Lease Terms");

  writeGlSheet(gl, payload);
  writeLeaseSheet(leases, payload, reconciliation);
  const netCells = payload.tenants.map((tenant, index) => {
    const name = tenantSheetName(index, tenant.lease.tenantName);
    const sheet = workbook.addWorksheet(name);
    return writeTenantSheet(
      sheet,
      index,
      payload,
      reconciliation.tenants[index],
      name,
    );
  });
  writeSummarySheet(summary, payload, reconciliation, netCells);

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

function writeGlSheet(sheet: ExcelJS.Worksheet, payload: ExportPayload): void {
  sheet.columns = [
    { width: 12 },
    { width: 28 },
    { width: 42 },
    { width: 14 },
    { width: 14 },
    { width: 12 },
    { width: 24 },
    { width: 36 },
    { width: 14 },
  ];
  headerRow(sheet, 1, [
    "Line ID",
    "Account",
    "Description",
    "Amount",
    "Controllable",
    "Variable",
    "Category",
    "Exclusion Tags",
    "Admin Class",
  ]);
  payload.glLines.forEach((line, index) => {
    const row = index + 2;
    sheet.getCell(row, 1).value = line.id;
    sheet.getCell(row, 2).value = line.account;
    sheet.getCell(row, 3).value = line.description;
    sheet.getCell(row, 4).value = line.amount;
    money(sheet.getCell(row, 4));
    sheet.getCell(row, 5).value = line.controllable;
    sheet.getCell(row, 6).value = line.variable;
    sheet.getCell(row, 7).value = line.category;
    sheet.getCell(row, 8).value = line.exclusionTags.join("; ");
    sheet.getCell(row, 9).value = line.adminClass;
  });
  const totalRow = payload.glLines.length + 2;
  sheet.getCell(totalRow, 3).value = "Total GL";
  sheet.getCell(totalRow, 3).font = { bold: true };
  setFormula(
    sheet.getCell(totalRow, 4),
    `SUM(D2:D${payload.glLines.length + 1})`,
    payload.glLines.reduce((sum, line) => sum + line.amount, 0),
  );
  money(sheet.getCell(totalRow, 4));
}

function writeLeaseSheet(
  sheet: ExcelJS.Worksheet,
  payload: ExportPayload,
  reconciliation: BuildingReconciliation,
): void {
  const headers = [
    "Tenant ID",
    "Tenant Name",
    "Suite",
    "Leased RSF",
    "Pro Rata Share",
    "Occupancy Start",
    "Occupancy End",
    "Expense Structure",
    "Base Year Amount",
    "Expense Stop Amount",
    "Expense Stop Unit",
    "Cap Mode",
    "Cap Rate",
    "Prior Year Controllable",
    "Base Year Controllable",
    "Cap Base Year",
    "Years Elapsed",
    "Gross-Up Enabled",
    "Gross-Up Threshold",
    "Admin Fee Rate",
    "Admin Fee Base",
    "Estimated Payments",
    ...Array.from({ length: MAX_EXCLUSIONS }, (_, i) => `Exclusion ${i + 1}`),
  ];
  headerRow(sheet, 1, headers);
  sheet.columns = headers.map((header) => ({ width: Math.max(14, header.length + 2) }));

  payload.tenants.forEach((tenant, index) => {
    const row = index + 2;
    const lease = tenant.lease;
    const result = reconciliation.tenants[index];
    sheet.getCell(row, 1).value = lease.tenantId;
    sheet.getCell(row, 2).value = lease.tenantName;
    sheet.getCell(row, 3).value = lease.suite;
    sheet.getCell(row, 4).value = lease.leasedRsf;
    if (lease.proRataShare == null) {
      setFormula(
        sheet.getCell(row, 5),
        `D${row}/Summary!$B$4`,
        result.proRataShare,
      );
    } else {
      sheet.getCell(row, 5).value = lease.proRataShare;
    }
    sheet.getCell(row, 5).numFmt = "0.0000%";
    sheet.getCell(row, 6).value = new Date(`${lease.occupancyStart}T00:00:00Z`);
    sheet.getCell(row, 6).numFmt = "yyyy-mm-dd";
    sheet.getCell(row, 7).value = new Date(`${lease.occupancyEnd}T00:00:00Z`);
    sheet.getCell(row, 7).numFmt = "yyyy-mm-dd";
    sheet.getCell(row, 8).value = lease.expenseStructure;
    sheet.getCell(row, 9).value = lease.baseYearAmount ?? 0;
    money(sheet.getCell(row, 9));
    sheet.getCell(row, 10).value = lease.expenseStopAmount ?? 0;
    sheet.getCell(row, 11).value = lease.expenseStopUnit ?? "";
    sheet.getCell(row, 12).value = lease.capMode;
    sheet.getCell(row, 13).value = lease.capRate ?? 0;
    sheet.getCell(row, 13).numFmt = "0.00%";
    sheet.getCell(row, 14).value = lease.priorYearControllable ?? 0;
    money(sheet.getCell(row, 14));
    sheet.getCell(row, 15).value = lease.baseYearControllable ?? 0;
    money(sheet.getCell(row, 15));
    sheet.getCell(row, 16).value = lease.capBaseYear ?? "";
    setFormula(
      sheet.getCell(row, 17),
      `IF(L${row}="CUMULATIVE",YEAR(Summary!$B$6)-N(${`P${row}`}),0)`,
      result.cap.yearsElapsed ?? 0,
    );
    sheet.getCell(row, 18).value = lease.grossUpEnabled;
    sheet.getCell(row, 19).value = lease.grossUpThresholdPct / 100;
    sheet.getCell(row, 19).numFmt = "0.00%";
    sheet.getCell(row, 20).value = lease.adminFeePct;
    sheet.getCell(row, 20).numFmt = "0.00%";
    sheet.getCell(row, 21).value = lease.adminFeeBase;
    sheet.getCell(row, 22).value = lease.estimatedPayments;
    money(sheet.getCell(row, 22));
    for (let i = 0; i < MAX_EXCLUSIONS; i += 1) {
      sheet.getCell(row, 23 + i).value = lease.exclusions[i] ?? "";
    }
  });
}

function writeSummarySheet(
  sheet: ExcelJS.Worksheet,
  payload: ExportPayload,
  reconciliation: BuildingReconciliation,
  netCells: Array<{ sheetName: string; netCell: string; shareCell: string; camCell: string }>,
): void {
  sheet.columns = [
    { width: 34 },
    { width: 42 },
    { width: 16 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 16 },
  ];
  sheet.getCell("A1").value = "CamRec reconciliation workbook";
  sheet.getCell("A1").font = { bold: true, size: 16 };
  sheet.getCell("A2").value = "Building";
  sheet.getCell("B2").value = payload.building.name;
  sheet.getCell("A3").value = "Address";
  sheet.getCell("B3").value = payload.building.address;
  sheet.getCell("A4").value = "Total RSF";
  sheet.getCell("B4").value = payload.building.totalRsf;
  sheet.getCell("A5").value = "Period start";
  sheet.getCell("B5").value = new Date(`${payload.building.periodStart}T00:00:00Z`);
  sheet.getCell("B5").numFmt = "yyyy-mm-dd";
  sheet.getCell("A6").value = "Period end";
  sheet.getCell("B6").value = new Date(`${payload.building.periodEnd}T00:00:00Z`);
  sheet.getCell("B6").numFmt = "yyyy-mm-dd";
  sheet.getCell("A7").value = "Actual average occupancy";
  sheet.getCell("B7").value = payload.building.actualOccupancyPct / 100;
  sheet.getCell("B7").numFmt = "0.00%";
  sheet.getCell("A8").value = "Period days";
  setFormula(sheet.getCell("B8"), "B6-B5+1", reconciliation.totalDays);
  sheet.getCell("A9").value =
    "Calculated cells use live Excel formulas. Click any amount to audit the math.";

  headerRow(sheet, 11, [
    "Tenant",
    "Suite",
    "Pro Rata Share",
    "Tenant CAM",
    "Estimates Paid",
    "Net True-Up",
    "Outcome",
  ]);

  netCells.forEach((ref, index) => {
    const row = 12 + index;
    const leaseRow = index + 2;
    const tenant = reconciliation.tenants[index];
    setFormula(sheet.getCell(row, 1), `'Lease Terms'!B${leaseRow}`, tenant.tenantName);
    setFormula(sheet.getCell(row, 2), `'Lease Terms'!C${leaseRow}`, tenant.suite);
    setFormula(sheet.getCell(row, 3), `'Lease Terms'!E${leaseRow}`, tenant.proRataShare);
    sheet.getCell(row, 3).numFmt = "0.0000%";
    setFormula(sheet.getCell(row, 4), `'${ref.sheetName}'!${ref.camCell}`, tenant.tenantShareAfterProration);
    money(sheet.getCell(row, 4));
    setFormula(sheet.getCell(row, 5), `'Lease Terms'!V${leaseRow}`, tenant.estimatedPayments);
    money(sheet.getCell(row, 5));
    setFormula(sheet.getCell(row, 6), `'${ref.sheetName}'!${ref.netCell}`, tenant.netTrueUp);
    money(sheet.getCell(row, 6));
    setFormula(
      sheet.getCell(row, 7),
      `IF(F${row}>0,"Balance Due",IF(F${row}<0,"Credit Due","Settled"))`,
      tenant.outcome === "BALANCE_DUE" ? "Balance Due" : tenant.outcome === "CREDIT_DUE" ? "Credit Due" : "Settled",
    );
  });

  const first = 12;
  const last = 11 + netCells.length;
  const totalRow = last + 1;
  sheet.getCell(totalRow, 1).value = "Building total";
  sheet.getCell(totalRow, 1).font = { bold: true };
  setFormula(sheet.getCell(totalRow, 4), `SUM(D${first}:D${last})`, reconciliation.tenants.reduce((s, t) => s + t.tenantShareAfterProration, 0));
  money(sheet.getCell(totalRow, 4));
  setFormula(sheet.getCell(totalRow, 5), `SUM(E${first}:E${last})`, reconciliation.tenants.reduce((s, t) => s + t.estimatedPayments, 0));
  money(sheet.getCell(totalRow, 5));
  setFormula(sheet.getCell(totalRow, 6), `SUM(F${first}:F${last})`, reconciliation.netReceivable);
  money(sheet.getCell(totalRow, 6));
}

function exclusionFormula(leaseRow: number, glRow: number): string {
  const hay = `'GL Expenses'!B${glRow}&" "&'GL Expenses'!C${glRow}&" "&'GL Expenses'!G${glRow}&" "&'GL Expenses'!H${glRow}`;
  const checks = Array.from({ length: MAX_EXCLUSIONS }, (_, i) => {
    const col = colLetter(23 + i);
    return `AND('Lease Terms'!${col}${leaseRow}<>"",ISNUMBER(SEARCH('Lease Terms'!${col}${leaseRow},${hay})))`;
  });
  return `IF(OR(${checks.join(",")}),TRUE,FALSE)`;
}

function writeTenantSheet(
  sheet: ExcelJS.Worksheet,
  index: number,
  payload: ExportPayload,
  result: TenantReconciliation,
  sheetName: string,
): { sheetName: string; netCell: string; shareCell: string; camCell: string } {
  const leaseRow = index + 2;
  const glCount = payload.glLines.length;
  const firstGl = 16;
  const lastGl = firstGl + glCount - 1;

  sheet.columns = [
    { width: 28 },
    { width: 36 },
    { width: 22 },
    { width: 16 },
    { width: 14 },
    { width: 14 },
    { width: 16 },
    { width: 16 },
    { width: 18 },
    { width: 16 },
  ];

  sheet.getCell("A1").value = "Tenant calculation";
  sheet.getCell("A1").font = { bold: true, size: 14 };
  sheet.getCell("A2").value = "Tenant";
  setFormula(sheet.getCell("B2"), `'Lease Terms'!B${leaseRow}`, result.tenantName);
  sheet.getCell("A3").value = "Suite";
  setFormula(sheet.getCell("B3"), `'Lease Terms'!C${leaseRow}`, result.suite);
  sheet.getCell("A4").value = "Pro rata share";
  setFormula(sheet.getCell("B4"), `'Lease Terms'!E${leaseRow}`, result.proRataShare);
  sheet.getCell("B4").numFmt = "0.0000%";
  sheet.getCell("A5").value = "Gross-up applies";
  setFormula(
    sheet.getCell("B5"),
    `AND('Lease Terms'!R${leaseRow}=TRUE,Summary!$B$7<'Lease Terms'!S${leaseRow})`,
    result.grossUpApplied,
  );
  sheet.getCell("A6").value = "Gross-up factor";
  setFormula(
    sheet.getCell("B6"),
    `IF(B5,'Lease Terms'!S${leaseRow}/Summary!$B$7,1)`,
    result.grossUpFactor,
  );

  headerRow(sheet, 15, [
    "Account",
    "Description",
    "Category",
    "GL Amount",
    "Excluded",
    "Included",
    "Grossed Up",
    "Controllable",
    "Non-Controllable",
    "Tax or Insurance",
  ]);

  payload.glLines.forEach((line, lineIndex) => {
    const row = firstGl + lineIndex;
    const glRow = lineIndex + 2;
    const lineResult = result.lines[lineIndex];
    setFormula(sheet.getCell(row, 1), `'GL Expenses'!B${glRow}`, line.account);
    setFormula(sheet.getCell(row, 2), `'GL Expenses'!C${glRow}`, line.description);
    setFormula(sheet.getCell(row, 3), `'GL Expenses'!G${glRow}`, line.category);
    setFormula(sheet.getCell(row, 4), `'GL Expenses'!D${glRow}`, line.amount);
    money(sheet.getCell(row, 4));
    setFormula(sheet.getCell(row, 5), exclusionFormula(leaseRow, glRow), lineResult.excluded);
    setFormula(sheet.getCell(row, 6), `IF(E${row},0,D${row})`, lineResult.includedAmount);
    money(sheet.getCell(row, 6));
    setFormula(
      sheet.getCell(row, 7),
      `IF(AND(F${row}<>0,'GL Expenses'!F${glRow}=TRUE,$B$5),ROUND(F${row}*$B$6,2),F${row})`,
      lineResult.adjustedAmount,
    );
    money(sheet.getCell(row, 7));
    setFormula(
      sheet.getCell(row, 8),
      `IF(AND(NOT(E${row}),'GL Expenses'!E${glRow}=TRUE),G${row},0)`,
      !lineResult.excluded && lineResult.controllable ? lineResult.adjustedAmount : 0,
    );
    money(sheet.getCell(row, 8));
    setFormula(
      sheet.getCell(row, 9),
      `IF(AND(NOT(E${row}),'GL Expenses'!E${glRow}=FALSE),G${row},0)`,
      !lineResult.excluded && !lineResult.controllable ? lineResult.adjustedAmount : 0,
    );
    money(sheet.getCell(row, 9));
    setFormula(
      sheet.getCell(row, 10),
      `IF(AND(NOT(E${row}),OR('GL Expenses'!I${glRow}="TAX",'GL Expenses'!I${glRow}="INSURANCE")),G${row},0)`,
      !lineResult.excluded && (lineResult.adminClass === "TAX" || lineResult.adminClass === "INSURANCE")
        ? lineResult.adjustedAmount
        : 0,
    );
    money(sheet.getCell(row, 10));
  });

  const calc = lastGl + 2;
  const controllableRow = calc;
  const nonCtrlRow = calc + 1;
  const ceilingRow = calc + 2;
  const cappedRow = calc + 3;
  const taxInsRow = calc + 4;
  const feeBaseRow = calc + 5;
  const feeRow = calc + 6;
  const beforeStopRow = calc + 7;
  const stopRow = calc + 8;
  const afterStopRow = calc + 9;
  const shareRow = calc + 10;
  const daysRow = calc + 11;
  const prorateRow = calc + 12;
  const camRow = calc + 13;
  const paidRow = calc + 14;
  const netRow = calc + 15;

  sheet.getCell(controllableRow, 1).value = "Controllable CAM actual";
  setFormula(sheet.getCell(controllableRow, 3), `SUM(H${firstGl}:H${lastGl})`, result.controllableActual);
  money(sheet.getCell(controllableRow, 3));

  sheet.getCell(nonCtrlRow, 1).value = "Non-controllable CAM";
  setFormula(sheet.getCell(nonCtrlRow, 3), `SUM(I${firstGl}:I${lastGl})`, result.nonControllable);
  money(sheet.getCell(nonCtrlRow, 3));

  sheet.getCell(ceilingRow, 1).value = "Controllable cap ceiling";
  setFormula(
    sheet.getCell(ceilingRow, 3),
    `IF('Lease Terms'!L${leaseRow}="NONE",C${controllableRow},IF('Lease Terms'!L${leaseRow}="NON_CUMULATIVE",ROUND('Lease Terms'!N${leaseRow}*(1+'Lease Terms'!M${leaseRow}),2),ROUND('Lease Terms'!O${leaseRow}*(1+'Lease Terms'!M${leaseRow})^'Lease Terms'!Q${leaseRow},2)))`,
    result.cap.ceiling ?? result.controllableActual,
  );
  money(sheet.getCell(ceilingRow, 3));

  sheet.getCell(cappedRow, 1).value = "Controllable CAM after cap";
  setFormula(
    sheet.getCell(cappedRow, 3),
    `MIN(C${controllableRow},C${ceilingRow})`,
    result.controllableAfterCap,
  );
  money(sheet.getCell(cappedRow, 3));

  sheet.getCell(taxInsRow, 1).value = "Taxes and insurance";
  setFormula(sheet.getCell(taxInsRow, 3), `SUM(J${firstGl}:J${lastGl})`, result.lines.filter((line) => !line.excluded && (line.adminClass === "TAX" || line.adminClass === "INSURANCE")).reduce((s, line) => s + line.adjustedAmount, 0));
  money(sheet.getCell(taxInsRow, 3));

  sheet.getCell(feeBaseRow, 1).value = "Admin fee base";
  setFormula(
    sheet.getCell(feeBaseRow, 3),
    `IF('Lease Terms'!U${leaseRow}="CONTROLLABLE_ONLY",C${cappedRow},IF('Lease Terms'!U${leaseRow}="ALL_CAM",C${cappedRow}+C${nonCtrlRow},C${cappedRow}+C${nonCtrlRow}-C${taxInsRow}))`,
    result.adminFeeBaseAmount,
  );
  money(sheet.getCell(feeBaseRow, 3));

  sheet.getCell(feeRow, 1).value = "Admin fee";
  setFormula(
    sheet.getCell(feeRow, 3),
    `ROUND(C${feeBaseRow}*'Lease Terms'!T${leaseRow},2)`,
    result.adminFee,
  );
  money(sheet.getCell(feeRow, 3));

  sheet.getCell(beforeStopRow, 1).value = "Recoverable before stop";
  setFormula(
    sheet.getCell(beforeStopRow, 3),
    `C${cappedRow}+C${nonCtrlRow}+C${feeRow}`,
    result.recoverableBeforeStop,
  );
  money(sheet.getCell(beforeStopRow, 3));

  sheet.getCell(stopRow, 1).value = "Base year / expense stop deduction";
  setFormula(
    sheet.getCell(stopRow, 3),
    `IF('Lease Terms'!H${leaseRow}="NNN",0,IF('Lease Terms'!H${leaseRow}="BASE_YEAR",'Lease Terms'!I${leaseRow},IF('Lease Terms'!K${leaseRow}="FIXED",'Lease Terms'!J${leaseRow},ROUND('Lease Terms'!J${leaseRow}*'Lease Terms'!D${leaseRow}/'Lease Terms'!E${leaseRow},2))))`,
    result.stopDeduction,
  );
  money(sheet.getCell(stopRow, 3));

  sheet.getCell(afterStopRow, 1).value = "Recoverable after stop";
  setFormula(
    sheet.getCell(afterStopRow, 3),
    `MAX(0,C${beforeStopRow}-C${stopRow})`,
    result.recoverableAfterStop,
  );
  money(sheet.getCell(afterStopRow, 3));

  sheet.getCell(shareRow, 1).value = "Tenant share before proration";
  setFormula(
    sheet.getCell(shareRow, 3),
    `ROUND(C${afterStopRow}*'Lease Terms'!E${leaseRow},2)`,
    result.tenantShareBeforeProration,
  );
  money(sheet.getCell(shareRow, 3));

  sheet.getCell(daysRow, 1).value = "Occupied days";
  setFormula(
    sheet.getCell(daysRow, 3),
    `MAX(0,MIN(Summary!$B$6,'Lease Terms'!G${leaseRow})-MAX(Summary!$B$5,'Lease Terms'!F${leaseRow})+1)`,
    result.occupiedDays,
  );

  sheet.getCell(prorateRow, 1).value = "Proration factor";
  setFormula(
    sheet.getCell(prorateRow, 3),
    `C${daysRow}/Summary!$B$8`,
    result.prorationFactor,
  );

  sheet.getCell(camRow, 1).value = "Tenant CAM after proration";
  setFormula(
    sheet.getCell(camRow, 3),
    `ROUND(C${shareRow}*C${prorateRow},2)`,
    result.tenantShareAfterProration,
  );
  money(sheet.getCell(camRow, 3));

  sheet.getCell(paidRow, 1).value = "Estimated payments paid";
  setFormula(
    sheet.getCell(paidRow, 3),
    `'Lease Terms'!V${leaseRow}`,
    result.estimatedPayments,
  );
  money(sheet.getCell(paidRow, 3));

  sheet.getCell(netRow, 1).value = "Net true-up";
  setFormula(
    sheet.getCell(netRow, 3),
    `C${camRow}-C${paidRow}`,
    result.netTrueUp,
  );
  money(sheet.getCell(netRow, 3));
  sheet.getCell(netRow, 1).font = { bold: true };

  sheet.getCell(netRow + 2, 1).value =
    "Positive net true-up is a balance due. Negative net true-up is a credit due.";

  return {
    sheetName,
    netCell: `C${netRow}`,
    shareCell: "B4",
    camCell: `C${camRow}`,
  };
}

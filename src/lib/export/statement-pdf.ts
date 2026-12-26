import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatPct, formatUsd } from "@/engine/money";
import type { BuildingSetup, TenantReconciliation } from "@/engine/types";
import type { Citation, ExtractedLease } from "@/lib/citations";

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 48;
const INK = rgb(0.11, 0.14, 0.19);
const MUTED = rgb(0.35, 0.38, 0.42);
const RULE = rgb(0.78, 0.74, 0.68);
const FOREST = rgb(0.12, 0.3, 0.23);
const DUE = rgb(0.54, 0.23, 0.16);

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width) {
      current = next;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

class StatementWriter {
  doc: PDFDocument;
  page: PDFPage;
  font: PDFFont;
  bold: PDFFont;
  y: number;

  constructor(doc: PDFDocument, font: PDFFont, bold: PDFFont) {
    this.doc = doc;
    this.font = font;
    this.bold = bold;
    this.page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    this.y = PAGE_HEIGHT - MARGIN;
  }

  ensure(space: number): void {
    if (this.y - space < MARGIN) {
      this.page = this.doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      this.y = PAGE_HEIGHT - MARGIN;
    }
  }

  text(value: string, options?: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; x?: number }): void {
    const size = options?.size ?? 10;
    const font = options?.bold ? this.bold : this.font;
    this.ensure(size + 4);
    this.page.drawText(value, {
      x: options?.x ?? MARGIN,
      y: this.y,
      size,
      font,
      color: options?.color ?? INK,
    });
    this.y -= size + 4;
  }

  paragraph(value: string, size = 9): void {
    const lines = wrap(value, this.font, size, PAGE_WIDTH - MARGIN * 2);
    for (const line of lines) this.text(line, { size, color: MUTED });
  }

  rule(): void {
    this.ensure(10);
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: PAGE_WIDTH - MARGIN, y: this.y },
      thickness: 0.6,
      color: RULE,
    });
    this.y -= 12;
  }

  row(label: string, value: string, emphasize = false): void {
    this.ensure(16);
    this.page.drawText(label, {
      x: MARGIN,
      y: this.y,
      size: 9,
      font: emphasize ? this.bold : this.font,
      color: INK,
    });
    const valueWidth = this.bold.widthOfTextAtSize(value, 9);
    this.page.drawText(value, {
      x: PAGE_WIDTH - MARGIN - valueWidth,
      y: this.y,
      size: 9,
      font: this.bold,
      color: INK,
    });
    this.y -= 14;
  }
}

function citationLine(label: string, value: string, citation: Citation | null): string {
  if (!citation) return `${label}: ${value} (no citation)`;
  return `${label}: ${value} — p. ${citation.page}, ${citation.clauseRef}: "${citation.quote}"`;
}

export async function buildTenantStatementPdf(
  building: BuildingSetup,
  result: TenantReconciliation,
  citations: ExtractedLease,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const writer = new StatementWriter(doc, font, bold);

  writer.text("CamRec", { size: 11, bold: true, color: FOREST });
  writer.text("CAM True-Up Statement", { size: 18, bold: true });
  writer.text(building.name, { size: 12, bold: true });
  writer.paragraph(building.address);
  writer.paragraph(
    `Reconciliation period ${building.periodStart} to ${building.periodEnd} · ${result.totalDays} days · Building RSF ${building.totalRsf.toLocaleString("en-US")} · Actual occupancy ${building.actualOccupancyPct.toFixed(2)}%`,
  );
  writer.rule();

  writer.text(result.tenantName, { size: 14, bold: true });
  writer.paragraph(
    `Suite ${result.suite} · ${result.leasedRsf.toLocaleString("en-US")} RSF · Pro rata share ${formatPct(result.proRataShare)} (${result.proRataSource === "override" ? "lease override" : "RSF / building RSF"})`,
  );
  writer.paragraph(
    `Occupied ${result.occupiedDays} of ${result.totalDays} days · Proration factor ${result.prorationFactor.toFixed(6)}`,
  );
  writer.rule();

  writer.text("Lease terms and citations", { size: 12, bold: true });
  const citationRows: Array<[string, string, Citation | null]> = [
    ["Tenant", citations.tenantName.value, citations.tenantName.citation],
    ["Suite", citations.suite.value, citations.suite.citation],
    ["Leased RSF", String(citations.leasedRsf.value), citations.leasedRsf.citation],
    ["Expense structure", citations.expenseStructure.value, citations.expenseStructure.citation],
    ["Cap mode", citations.capMode.value, citations.capMode.citation],
    ["Gross-up", citations.grossUpEnabled.value ? `Yes, ${citations.grossUpThresholdPct.value}%` : "No", citations.grossUpEnabled.citation],
    ["Admin fee", `${citations.adminFeePct.value}% · ${citations.adminFeeBase.value}`, citations.adminFeePct.citation],
    ["Exclusions", citations.exclusions.value.join("; ") || "None", citations.exclusions.citation],
  ];
  for (const [label, value, citation] of citationRows) {
    writer.paragraph(citationLine(label, value, citation), 8);
  }
  writer.rule();

  writer.text("Calculation", { size: 12, bold: true });
  writer.row("1. GL expenses after exclusions", formatUsd(result.includedTotal));
  writer.row("   Excluded expenses", formatUsd(result.excludedTotal));
  writer.row(
    "2. After gross-up",
    result.grossUpApplied
      ? `${formatUsd(result.adjustedTotal)} (factor ${result.grossUpFactor.toFixed(6)})`
      : formatUsd(result.adjustedTotal),
  );
  writer.row("3. Controllable CAM", formatUsd(result.controllableActual));
  writer.row("   Non-controllable CAM", formatUsd(result.nonControllable));
  writer.row(
    "4. Controllable CAM after cap",
    result.cap.mode === "NONE"
      ? formatUsd(result.controllableAfterCap)
      : `${formatUsd(result.controllableAfterCap)} (ceiling ${formatUsd(result.cap.ceiling ?? 0)})`,
  );
  writer.row("5. Admin fee", `${formatUsd(result.adminFee)} on ${formatUsd(result.adminFeeBaseAmount)}`);
  writer.row("   Recoverable before stop", formatUsd(result.recoverableBeforeStop));
  writer.row("6. Base year / expense stop", formatUsd(result.stopDeduction));
  writer.paragraph(result.stopDeductionNote, 8);
  writer.row("   Recoverable after stop", formatUsd(result.recoverableAfterStop));
  writer.row("7. Tenant pro rata share", formatUsd(result.tenantShareBeforeProration));
  writer.row("8. After partial-year proration", formatUsd(result.tenantShareAfterProration));
  writer.row("9. Estimated payments paid", formatUsd(result.estimatedPayments));
  writer.rule();

  const outcomeLabel =
    result.outcome === "BALANCE_DUE"
      ? "Balance Due"
      : result.outcome === "CREDIT_DUE"
        ? "Credit Due"
        : "Settled";
  const amount = formatUsd(Math.abs(result.netTrueUp));
  writer.text(`${outcomeLabel}: ${amount}`, {
    size: 14,
    bold: true,
    color: result.outcome === "CREDIT_DUE" ? FOREST : DUE,
  });
  writer.paragraph(
    "This statement was produced by the CamRec deterministic reconciliation engine. Lease citations were reviewed and signed off before the true-up was calculated.",
  );

  writer.y -= 8;
  writer.text("Expense detail", { size: 12, bold: true });
  for (const line of result.lines) {
    const status = line.excluded
      ? `Excluded (${line.exclusionReason})`
      : line.grossUpApplied
        ? `Grossed up to ${formatUsd(line.adjustedAmount)}`
        : formatUsd(line.adjustedAmount);
    writer.paragraph(
      `${line.account} · ${line.description} · GL ${formatUsd(line.originalAmount)} · ${status}`,
      8,
    );
  }

  return doc.save();
}

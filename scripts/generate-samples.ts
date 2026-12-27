import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import {
  SAMPLE_BUILDING,
  SAMPLE_TENANTS,
  sampleGlCsv,
  sampleLeasePages,
  samplePaymentsCsv,
} from "../src/lib/sample/maple-ridge";

const OUT = path.join(process.cwd(), "public", "samples");

function wrapLine(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text];
  const words = text.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > maxChars) {
      if (current) lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function writeLeasePdf(fileName: string, pages: string[]): Promise<void> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  pages.forEach((pageText, index) => {
    const page = doc.addPage([612, 792]);
    const { height } = page.getSize();
    let y = height - 56;
    const lines = pageText.split("\n").flatMap((line) => wrapLine(line, 88));
    lines.forEach((line, lineIndex) => {
      page.drawText(line, {
        x: 54,
        y,
        size: lineIndex === 0 ? 13 : 11,
        font: lineIndex === 0 ? bold : font,
        color: rgb(0.12, 0.14, 0.16),
      });
      y -= lineIndex === 0 ? 22 : 16;
    });
    page.drawText(`Page ${index + 1} of ${pages.length}`, {
      x: 54,
      y: 36,
      size: 9,
      font,
      color: rgb(0.35, 0.35, 0.35),
    });
  });
  const bytes = await doc.save();
  await writeFile(path.join(OUT, "leases", fileName), bytes);
}

async function main(): Promise<void> {
  await mkdir(path.join(OUT, "leases"), { recursive: true });
  for (const tenant of SAMPLE_TENANTS) {
    await writeLeasePdf(tenant.fileName, sampleLeasePages(tenant));
  }
  await writeFile(path.join(OUT, "maple-ridge-gl.csv"), sampleGlCsv());
  await writeFile(path.join(OUT, "maple-ridge-payments.csv"), samplePaymentsCsv());
  await writeFile(
    path.join(OUT, "maple-ridge-building.json"),
    JSON.stringify(
      {
        building: SAMPLE_BUILDING,
        leases: SAMPLE_TENANTS.map((tenant) => tenant.fileName),
        gl: "maple-ridge-gl.csv",
        payments: "maple-ridge-payments.csv",
      },
      null,
      2,
    ),
  );
  console.log(`Wrote sample files to ${OUT}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

import { extractText } from "unpdf";
import type { PdfPageText } from "./citations";

const MAX_PAGES = 40;

export async function extractPdfPages(bytes: Uint8Array): Promise<PdfPageText[]> {
  const result = await extractText(bytes, { mergePages: false });
  const pages = Array.isArray(result.text) ? result.text : [result.text];
  if (pages.length > MAX_PAGES) {
    throw new Error(`Lease PDF has ${pages.length} pages. CamRec accepts up to ${MAX_PAGES} pages.`);
  }
  return pages.map((text, index) => ({
    page: index + 1,
    text: text ?? "",
  }));
}

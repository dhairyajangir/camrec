import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extractPdfPages } from "../pdf-text";
import { SAMPLE_TENANTS } from "../sample/maple-ridge";
import { extractLeaseWithRegex } from "./regex";

describe("sample lease PDF extraction", () => {
  it("preserves page numbers and extracts cited terms from generated PDFs", async () => {
    for (const tenant of SAMPLE_TENANTS) {
      const file = path.join(process.cwd(), "public", "samples", "leases", tenant.fileName);
      const bytes = new Uint8Array(await readFile(file));
      const pages = await extractPdfPages(bytes);
      expect(pages).toHaveLength(4);
      expect(pages[0].page).toBe(1);
      expect(pages[2].text).toMatch(/Section 4\.03/);
      const extracted = extractLeaseWithRegex(pages);
      expect(extracted.tenantName.value).toBe(tenant.tenantName);
      expect(extracted.tenantName.citation?.page).toBe(1);
      expect(extracted.expenseStructure.value).toBe(tenant.expenseStructure);
      expect(extracted.capMode.value).toBe(tenant.capMode);
      expect(extracted.capRatePct.value).toBe(tenant.capRatePct);
      expect(extracted.grossUpEnabled.value).toBe(tenant.grossUpEnabled);
      expect(extracted.adminFeeBase.value).toBe(tenant.adminFeeBase);
      expect(extracted.exclusions.value).toEqual(tenant.exclusions);
      expect(extracted.occupancyStart.value).toBe(tenant.commencement);
    }
  });
});

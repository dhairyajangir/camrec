import { describe, expect, it } from "vitest";
import { SAMPLE_TENANTS, sampleLeasePages } from "../sample/maple-ridge";
import { extractLeaseWithRegex } from "./regex";

describe("regex lease extraction", () => {
  it("extracts every sample tenant with page-cited clauses", () => {
    for (const tenant of SAMPLE_TENANTS) {
      const pages = sampleLeasePages(tenant).map((text, index) => ({
        page: index + 1,
        text,
      }));
      const extracted = extractLeaseWithRegex(pages);
      expect(extracted.tenantName.value).toBe(tenant.tenantName);
      expect(extracted.tenantName.citation?.page).toBe(1);
      expect(extracted.suite.value).toBe(tenant.suite);
      expect(extracted.leasedRsf.value).toBe(tenant.leasedRsf);
      expect(extracted.occupancyStart.value).toBe(tenant.commencement);
      expect(extracted.occupancyStart.citation?.page).toBe(2);
      expect(extracted.occupancyEnd.value).toBe(tenant.expiration);
      expect(extracted.expenseStructure.value).toBe(tenant.expenseStructure);
      expect(extracted.expenseStructure.citation?.page).toBe(3);
      expect(extracted.capMode.value).toBe(tenant.capMode);
      expect(extracted.capRatePct.value).toBe(tenant.capRatePct);
      expect(extracted.priorYearControllable.value).toBe(tenant.priorYearControllable);
      expect(extracted.baseYearControllable.value).toBe(tenant.baseYearControllable);
      expect(extracted.capBaseYear.value).toBe(tenant.capBaseYear);
      expect(extracted.baseYearAmount.value).toBe(tenant.baseYearAmount);
      expect(extracted.expenseStopAmount.value).toBe(tenant.expenseStopAmount);
      expect(extracted.expenseStopUnit.value).toBe(tenant.expenseStopUnit);
      expect(extracted.grossUpEnabled.value).toBe(tenant.grossUpEnabled);
      expect(extracted.adminFeePct.value).toBe(tenant.adminFeePct);
      expect(extracted.adminFeeBase.value).toBe(tenant.adminFeeBase);
      expect(extracted.exclusions.value).toEqual(tenant.exclusions);
      expect(extracted.exclusions.citation?.page).toBe(4);
      expect(extracted.exclusions.citation?.quote.length).toBeGreaterThan(10);
      expect(extracted.proRataSharePct.value).toBeCloseTo(
        (tenant.leasedRsf / 18500) * 100,
        3,
      );
    }
  });
});

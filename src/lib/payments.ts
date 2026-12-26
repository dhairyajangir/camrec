import type { TenantPaymentRow } from "./csv";
import { normalizeName } from "./csv";

export function matchPayment(
  tenantName: string,
  suite: string,
  payments: TenantPaymentRow[],
): number {
  const name = normalizeName(tenantName);
  const suiteKey = normalizeName(suite);
  const exact = payments.find(
    (row) =>
      normalizeName(row.tenantName) === name &&
      (!row.suite || !suiteKey || normalizeName(row.suite) === suiteKey),
  );
  if (exact) return exact.amount;
  const byName = payments.find((row) => normalizeName(row.tenantName) === name);
  return byName?.amount ?? 0;
}

import { EngineError } from "./types";

/**
 * Convert dollars to integer cents using half-up rounding, matching Excel ROUND.
 * All engine money math is performed in cents after this conversion.
 */
export function toCents(dollars: number): number {
  if (!Number.isFinite(dollars)) {
    throw new EngineError(`Amount must be a finite number, received ${dollars}`);
  }
  const sign = dollars < 0 ? -1 : 1;
  return sign * Math.round(Math.abs(dollars) * 100 + 1e-8);
}

export function fromCents(cents: number): number {
  return cents / 100;
}

/** Round a dollar amount to the nearest cent, half up. */
export function roundMoney(dollars: number): number {
  return fromCents(toCents(dollars));
}

/** Multiply cents by a dimensionless factor and round half up to the nearest cent. */
export function mulCents(cents: number, factor: number): number {
  if (!Number.isFinite(factor)) {
    throw new EngineError(`Factor must be a finite number, received ${factor}`);
  }
  const sign = cents < 0 ? -1 : 1;
  return sign * Math.round(Math.abs(cents) * factor + 1e-8);
}

export function sumCents(values: number[]): number {
  return values.reduce((acc, value) => acc + value, 0);
}

export function formatUsd(dollars: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(dollars);
}

export function formatPct(fraction: number, digits = 4): string {
  return `${(fraction * 100).toFixed(digits)}%`;
}

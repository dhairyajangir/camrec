import { EngineError } from "./types";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parse YYYY-MM-DD as a UTC calendar date so local timezones cannot shift the day. */
export function parseIsoDate(iso: string): Date {
  const match = ISO_DATE.exec(iso);
  if (!match) {
    throw new EngineError(`Invalid date "${iso}". Use YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new EngineError(`Invalid calendar date "${iso}".`);
  }
  return date;
}

export function formatIsoDate(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Inclusive calendar-day count. Jan 1 through Jan 1 is 1 day. */
export function inclusiveDays(start: Date, end: Date): number {
  const ms = end.getTime() - start.getTime();
  if (ms < 0) return 0;
  return Math.round(ms / 86_400_000) + 1;
}

export function maxDate(a: Date, b: Date): Date {
  return a.getTime() >= b.getTime() ? a : b;
}

export function minDate(a: Date, b: Date): Date {
  return a.getTime() <= b.getTime() ? a : b;
}

export function periodDayCount(periodStart: string, periodEnd: string): number {
  const start = parseIsoDate(periodStart);
  const end = parseIsoDate(periodEnd);
  if (end.getTime() < start.getTime()) {
    throw new EngineError("Reconciliation period end date is before the start date.");
  }
  return inclusiveDays(start, end);
}

export function occupiedDaysInPeriod(
  periodStart: string,
  periodEnd: string,
  occupancyStart: string,
  occupancyEnd: string,
): number {
  const pStart = parseIsoDate(periodStart);
  const pEnd = parseIsoDate(periodEnd);
  const oStart = parseIsoDate(occupancyStart);
  const oEnd = parseIsoDate(occupancyEnd);
  if (pEnd.getTime() < pStart.getTime()) {
    throw new EngineError("Reconciliation period end date is before the start date.");
  }
  if (oEnd.getTime() < oStart.getTime()) {
    throw new EngineError("Lease occupancy end date is before the start date.");
  }
  const overlapStart = maxDate(pStart, oStart);
  const overlapEnd = minDate(pEnd, oEnd);
  return inclusiveDays(overlapStart, overlapEnd);
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

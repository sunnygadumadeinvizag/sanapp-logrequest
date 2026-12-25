/**
 * 3-level effort classification & split helper (IST wall-clock).
 *
 * Level 1 — Day Type:  workingDay | onLeave | onHoliday
 * Level 2 — Location:  office | home | away
 * Level 3 — Timing:    officeHours (09:00–17:30 IST) | beyondHours (outside 09:00–17:30 IST)
 *
 * Within each level, the selected options' minutes must sum to `actualMinutes`.
 */

export const OFFICE_START_MIN = 9 * 60; // 09:00 IST = 540
export const OFFICE_END_MIN = 17 * 60 + 30; // 17:30 IST = 1050

export type DayTypeKey = "workingDay" | "onLeave" | "onHoliday";
export type LocationKey = "office" | "home" | "away";
export type TimingKey = "officeHours" | "beyondHours";

export type EffortBreakdown = {
  dayType: Partial<Record<DayTypeKey, number>>;
  location: Partial<Record<LocationKey, number>>;
  timing: Partial<Record<TimingKey, number>>;
};

export type LegacyEffortFlags = {
  onLeave?: boolean | null;
  onHoliday?: boolean | null;
  beyondHoursOffice?: boolean | null;
  beyondHoursHome?: boolean | null;
};

export const DAY_TYPE_LABELS: Record<DayTypeKey, string> = {
  workingDay: "Working Day",
  onLeave: "On Leave",
  onHoliday: "On Holiday",
};

export const LOCATION_LABELS: Record<LocationKey, string> = {
  office: "From Office",
  home: "From Home",
  away: "Away from Office & Home",
};

export const LOCATION_SHORT_LABELS: Record<LocationKey, string> = {
  office: "Office",
  home: "Home",
  away: "Away",
};

export const TIMING_LABELS: Record<TimingKey, string> = {
  officeHours: "During Office Hours (09:00–17:30)",
  beyondHours: "Beyond Office Hours",
};

export const TIMING_SHORT_LABELS: Record<TimingKey, string> = {
  officeHours: "Office Hrs",
  beyondHours: "Beyond Hrs",
};

/** Compute office-hours vs beyond-hours split from a time slot, scaled to actualMinutes. */
export function computeTimingSplit(
  startMin: number | null | undefined,
  endMin: number | null | undefined,
  actualMinutes: number
): Partial<Record<TimingKey, number>> {
  const actual = Math.max(0, Math.round(actualMinutes || 0));
  if (actual === 0) return { officeHours: 0 };
  if (startMin === null || startMin === undefined || endMin === null || endMin === undefined || endMin <= startMin) {
    return { officeHours: actual };
  }
  const slotSpan = endMin - startMin;
  const overlapStart = Math.max(startMin, OFFICE_START_MIN);
  const overlapEnd = Math.min(endMin, OFFICE_END_MIN);
  const rawOffice = Math.max(0, overlapEnd - overlapStart);
  const rawBeyond = Math.max(0, slotSpan - rawOffice);

  if (rawBeyond === 0) return { officeHours: actual };
  if (rawOffice === 0) return { beyondHours: actual };

  const scaledOffice = Math.max(1, Math.min(actual - 1, Math.round((rawOffice / slotSpan) * actual)));
  const scaledBeyond = actual - scaledOffice;
  return { officeHours: scaledOffice, beyondHours: scaledBeyond };
}

export function defaultEffortBreakdown(
  startMin: number | null | undefined,
  endMin: number | null | undefined,
  actualMinutes: number
): EffortBreakdown {
  const actual = Math.max(0, Math.round(actualMinutes || 0));
  return {
    dayType: { workingDay: actual },
    location: { office: actual },
    timing: computeTimingSplit(startMin, endMin, actual),
  };
}

function cleanMap<K extends string>(
  raw: unknown,
  keys: readonly K[]
): Partial<Record<K, number>> {
  const out: Partial<Record<K, number>> = {};
  if (!raw || typeof raw !== "object") return out;
  const obj = raw as Record<string, unknown>;
  for (const k of keys) {
    const v = obj[k];
    if (v === undefined || v === null || v === "") continue;
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) {
      out[k] = Math.round(n);
    }
  }
  return out;
}

/**
 * Normalize a stored JSON breakdown or reconstruct cleanly from legacy booleans.
 */
export function normalizeEffortBreakdown(
  raw: unknown,
  legacy: LegacyEffortFlags,
  actualMinutes: number,
  startMin?: number | null,
  endMin?: number | null
): EffortBreakdown {
  const actual = Math.max(0, Math.round(actualMinutes || 0));
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    const dayType = cleanMap<DayTypeKey>(obj.dayType, ["workingDay", "onLeave", "onHoliday"]);
    const location = cleanMap<LocationKey>(obj.location, ["office", "home", "away"]);
    const timing = cleanMap<TimingKey>(obj.timing, ["officeHours", "beyondHours"]);
    if (
      Object.keys(dayType).length > 0 &&
      Object.keys(location).length > 0 &&
      Object.keys(timing).length > 0
    ) {
      return { dayType, location, timing };
    }
  }

  // Fallback from legacy boolean columns
  const dayType: Partial<Record<DayTypeKey, number>> = {};
  if (legacy.onLeave) dayType.onLeave = actual;
  else if (legacy.onHoliday) dayType.onHoliday = actual;
  else dayType.workingDay = actual;

  const location: Partial<Record<LocationKey, number>> = {};
  if (legacy.beyondHoursHome && !legacy.beyondHoursOffice) location.home = actual;
  else location.office = actual;

  const timing: Partial<Record<TimingKey, number>> =
    legacy.beyondHoursOffice || legacy.beyondHoursHome
      ? { beyondHours: actual }
      : computeTimingSplit(startMin, endMin, actual);

  return { dayType, location, timing };
}

function sumValues(map: Record<string, number | undefined>): { count: number; total: number } {
  let count = 0;
  let total = 0;
  for (const v of Object.values(map)) {
    if (typeof v === "number" && Number.isFinite(v) && v > 0) {
      count += 1;
      total += Math.round(v);
    }
  }
  return { count, total };
}

/**
 * Validate that every level has at least one selection and sums to `actualMinutes`.
 * Returns null if valid, or a human-readable error message.
 */
export function validateEffortBreakdown(
  b: EffortBreakdown,
  actualMinutes: number
): string | null {
  const actual = Math.max(0, Math.round(actualMinutes || 0));
  const dt = sumValues(b.dayType);
  if (dt.count === 0) return "Select at least one Day Type (Working Day / On Leave / On Holiday).";
  if (dt.total !== actual) return `Day Type minutes (${dt.total}m) must equal actual effort (${actual}m).`;

  const loc = sumValues(b.location);
  if (loc.count === 0) return "Select at least one Location (From Office / From Home / Away).";
  if (loc.total !== actual) return `Location minutes (${loc.total}m) must equal actual effort (${actual}m).`;

  const tm = sumValues(b.timing);
  if (tm.count === 0) return "Select at least one Timing (During Office Hours / Beyond Office Hours).";
  if (tm.total !== actual) return `Timing minutes (${tm.total}m) must equal actual effort (${actual}m).`;

  return null;
}

/** Keep legacy boolean columns synchronized with the structured breakdown. */
export function legacyFlagsFromBreakdown(b: EffortBreakdown): {
  onLeave: boolean;
  onHoliday: boolean;
  beyondHoursOffice: boolean;
  beyondHoursHome: boolean;
} {
  const onLeave = (b.dayType.onLeave ?? 0) > 0;
  const onHoliday = (b.dayType.onHoliday ?? 0) > 0;
  const hasBeyond = (b.timing.beyondHours ?? 0) > 0;
  const hasOffice = (b.location.office ?? 0) > 0;
  const hasHome = (b.location.home ?? 0) > 0;
  return {
    onLeave,
    onHoliday,
    beyondHoursOffice: hasBeyond && hasOffice,
    beyondHoursHome: hasBeyond && hasHome,
  };
}

/** Compact display tags for a breakdown (hides minutes when single full selection). */
export function breakdownBadges(
  b: EffortBreakdown,
  actualMinutes: number
): { label: string; group: "dayType" | "location" | "timing" }[] {
  const out: { label: string; group: "dayType" | "location" | "timing" }[] = [];
  const fmt = (m: number) => {
    const h = Math.floor(m / 60);
    const r = m % 60;
    if (h && r) return `${h}h ${r}m`;
    if (h) return `${h}h`;
    return `${r}m`;
  };

  const dtKeys = (Object.entries(b.dayType).filter(([, v]) => (v ?? 0) > 0) as [DayTypeKey, number][]);
  for (const [k, v] of dtKeys) {
    if (k === "workingDay" && dtKeys.length === 1) continue; // default implied
    out.push({
      label: dtKeys.length > 1 || v !== actualMinutes ? `${DAY_TYPE_LABELS[k]} ${fmt(v)}` : DAY_TYPE_LABELS[k],
      group: "dayType",
    });
  }

  const locKeys = (Object.entries(b.location).filter(([, v]) => (v ?? 0) > 0) as [LocationKey, number][]);
  for (const [k, v] of locKeys) {
    out.push({
      label: locKeys.length > 1 || v !== actualMinutes ? `${LOCATION_SHORT_LABELS[k]} ${fmt(v)}` : LOCATION_SHORT_LABELS[k],
      group: "location",
    });
  }

  const tmKeys = (Object.entries(b.timing).filter(([, v]) => (v ?? 0) > 0) as [TimingKey, number][]);
  for (const [k, v] of tmKeys) {
    out.push({
      label: tmKeys.length > 1 || v !== actualMinutes ? `${TIMING_SHORT_LABELS[k]} ${fmt(v)}` : TIMING_SHORT_LABELS[k],
      group: "timing",
    });
  }

  return out;
}

export type BreakdownTotals = {
  workingDay: number;
  onLeave: number;
  onHoliday: number;
  office: number;
  home: number;
  away: number;
  officeHours: number;
  beyondHours: number;
};

export function emptyBreakdownTotals(): BreakdownTotals {
  return {
    workingDay: 0,
    onLeave: 0,
    onHoliday: 0,
    office: 0,
    home: 0,
    away: 0,
    officeHours: 0,
    beyondHours: 0,
  };
}

export function addToBreakdownTotals(totals: BreakdownTotals, b: EffortBreakdown): void {
  totals.workingDay += b.dayType.workingDay ?? 0;
  totals.onLeave += b.dayType.onLeave ?? 0;
  totals.onHoliday += b.dayType.onHoliday ?? 0;
  totals.office += b.location.office ?? 0;
  totals.home += b.location.home ?? 0;
  totals.away += b.location.away ?? 0;
  totals.officeHours += b.timing.officeHours ?? 0;
  totals.beyondHours += b.timing.beyondHours ?? 0;
}

/** Check if an effort breakdown matches optional filters. */
export function matchesBreakdownFilters(
  b: EffortBreakdown,
  filters: {
    dayType?: string | null;
    location?: string | null;
    timing?: string | null;
  }
): boolean {
  if (filters.dayType && filters.dayType in DAY_TYPE_LABELS) {
    if ((b.dayType[filters.dayType as DayTypeKey] ?? 0) <= 0) return false;
  }
  if (filters.location && filters.location in LOCATION_LABELS) {
    if ((b.location[filters.location as LocationKey] ?? 0) <= 0) return false;
  }
  if (filters.timing && filters.timing in TIMING_LABELS) {
    if ((b.timing[filters.timing as TimingKey] ?? 0) <= 0) return false;
  }
  return true;
}

/**
 * Combined 3-level effort classification & split helper (IST wall-clock).
 *
 * Each split (`EffortSegment`) captures ONE complete combination of:
 *   1. Day Type:  workingDay | onLeave | onHoliday
 *   2. Location:  office | home | away
 *   3. Timing:    officeHours (09:00–18:00 IST) | beyondHours (outside 09:00–18:00 IST)
 *   + minutes
 *
 * The sum of all segments' `minutes` must equal `actualMinutes`.
 * The aggregate maps (`dayType`, `location`, `timing`) are always derived from `segments`
 * so filtering, summaries, and reports work seamlessly.
 */

export const OFFICE_START_MIN = 9 * 60; // 09:00 IST = 540
export const OFFICE_END_MIN = 18 * 60; // 18:00 IST = 1080 (6:00 PM)

export type DayTypeKey = "workingDay" | "onLeave" | "onHoliday";
export type LocationKey = "office" | "home" | "away";
export type TimingKey = "officeHours" | "beyondHours";

export type EffortSegment = {
  dayType: DayTypeKey;
  location: LocationKey;
  timing: TimingKey;
  minutes: number;
};

export type EffortBreakdown = {
  segments: EffortSegment[];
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

export const DAY_TYPE_KEYS: readonly DayTypeKey[] = ["workingDay", "onLeave", "onHoliday"];
export const LOCATION_KEYS: readonly LocationKey[] = ["office", "home", "away"];
export const TIMING_KEYS: readonly TimingKey[] = ["officeHours", "beyondHours"];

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
  officeHours: "During Office Hours (09:00–18:00)",
  beyondHours: "Beyond Office Hours",
};

export const TIMING_SHORT_LABELS: Record<TimingKey, string> = {
  officeHours: "Office Hrs",
  beyondHours: "Beyond Hrs",
};

function fmtMinShort(m: number): string {
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h && r) return `${h}h ${r}m`;
  if (h) return `${h}h`;
  return `${r}m`;
}

/** Build a complete `EffortBreakdown` with derived aggregate maps from `segments`. */
export function breakdownFromSegments(segments: EffortSegment[]): EffortBreakdown {
  const dayType: Partial<Record<DayTypeKey, number>> = {};
  const location: Partial<Record<LocationKey, number>> = {};
  const timing: Partial<Record<TimingKey, number>> = {};

  for (const s of segments) {
    const mins = Math.max(0, Math.round(Number(s.minutes) || 0));
    if (mins <= 0) continue;
    dayType[s.dayType] = (dayType[s.dayType] ?? 0) + mins;
    location[s.location] = (location[s.location] ?? 0) + mins;
    timing[s.timing] = (timing[s.timing] ?? 0) + mins;
  }

  return { segments, dayType, location, timing };
}

/** Compute office-hours vs beyond-hours split from a time slot, scaled to actualMinutes. */
export function computeTimingSplit(
  startMin: number | null | undefined,
  endMin: number | null | undefined,
  actualMinutes: number
): Partial<Record<TimingKey, number>> {
  const actual = Math.max(0, Math.round(actualMinutes || 0));
  if (actual === 0) return { officeHours: 0 };
  if (
    startMin === null ||
    startMin === undefined ||
    endMin === null ||
    endMin === undefined ||
    endMin <= startMin
  ) {
    return { officeHours: actual };
  }
  const slotSpan = endMin - startMin;
  const overlapStart = Math.max(startMin, OFFICE_START_MIN);
  const overlapEnd = Math.min(endMin, OFFICE_END_MIN);
  const rawOffice = Math.max(0, overlapEnd - overlapStart);
  const rawBeyond = Math.max(0, slotSpan - rawOffice);

  if (rawBeyond === 0) return { officeHours: actual };
  if (rawOffice === 0) return { beyondHours: actual };

  if (actual <= 1) return { officeHours: actual };
  const scaledOffice = Math.max(1, Math.min(actual - 1, Math.round((rawOffice / slotSpan) * actual)));
  const scaledBeyond = actual - scaledOffice;
  return { officeHours: scaledOffice, beyondHours: scaledBeyond };
}

export function defaultEffortBreakdown(
  startMin: number | null | undefined,
  endMin: number | null | undefined,
  actualMinutes: number,
  dayType: DayTypeKey = "workingDay",
  location: LocationKey = "office"
): EffortBreakdown {
  const actual = Math.max(0, Math.round(actualMinutes || 0));
  const tm = computeTimingSplit(startMin, endMin, actual);
  const segments: EffortSegment[] = [];
  if ((tm.officeHours ?? 0) > 0) {
    segments.push({ dayType, location, timing: "officeHours", minutes: tm.officeHours! });
  }
  if ((tm.beyondHours ?? 0) > 0) {
    segments.push({ dayType, location, timing: "beyondHours", minutes: tm.beyondHours! });
  }
  if (segments.length === 0) {
    segments.push({ dayType, location, timing: "officeHours", minutes: actual });
  }
  return breakdownFromSegments(segments);
}

function sanitizeSegment(raw: unknown): EffortSegment | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const dayType = DAY_TYPE_KEYS.includes(obj.dayType as DayTypeKey)
    ? (obj.dayType as DayTypeKey)
    : "workingDay";
  const location = LOCATION_KEYS.includes(obj.location as LocationKey)
    ? (obj.location as LocationKey)
    : "office";
  const timing = TIMING_KEYS.includes(obj.timing as TimingKey)
    ? (obj.timing as TimingKey)
    : "officeHours";
  const minutes = Math.max(0, Math.round(Number(obj.minutes) || 0));
  return { dayType, location, timing, minutes };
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
 * Normalize a stored JSON breakdown (new `segments[]` or older map-only shape)
 * or reconstruct cleanly from legacy boolean columns.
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

    // Preferred new shape: segments[]
    if (Array.isArray(obj.segments) && obj.segments.length > 0) {
      const segs = obj.segments
        .map(sanitizeSegment)
        .filter((s): s is EffortSegment => s !== null);
      if (segs.length > 0) {
        return breakdownFromSegments(segs);
      }
    }

    // Legacy map-only shape — convert into best-effort combined segments
    const dtMap = cleanMap<DayTypeKey>(obj.dayType, DAY_TYPE_KEYS);
    const locMap = cleanMap<LocationKey>(obj.location, LOCATION_KEYS);
    const tmMap = cleanMap<TimingKey>(obj.timing, TIMING_KEYS);
    const dtEntries = Object.entries(dtMap) as [DayTypeKey, number][];
    const locEntries = Object.entries(locMap) as [LocationKey, number][];
    const tmEntries = Object.entries(tmMap) as [TimingKey, number][];
    if (dtEntries.length > 0 && locEntries.length > 0 && tmEntries.length > 0) {
      const primaryDt = dtEntries.sort((a, b) => b[1] - a[1])[0][0];
      const primaryLoc = locEntries.sort((a, b) => b[1] - a[1])[0][0];
      const primaryTm = tmEntries.sort((a, b) => b[1] - a[1])[0][0];
      if (dtEntries.length === 1 && locEntries.length === 1 && tmEntries.length >= 1) {
        return breakdownFromSegments(
          tmEntries.map(([tm, mins]) => ({
            dayType: primaryDt,
            location: primaryLoc,
            timing: tm,
            minutes: mins,
          }))
        );
      }
      if (dtEntries.length === 1 && tmEntries.length === 1 && locEntries.length >= 1) {
        return breakdownFromSegments(
          locEntries.map(([loc, mins]) => ({
            dayType: primaryDt,
            location: loc,
            timing: primaryTm,
            minutes: mins,
          }))
        );
      }
      if (locEntries.length === 1 && tmEntries.length === 1 && dtEntries.length >= 1) {
        return breakdownFromSegments(
          dtEntries.map(([dt, mins]) => ({
            dayType: dt,
            location: primaryLoc,
            timing: primaryTm,
            minutes: mins,
          }))
        );
      }
      return breakdownFromSegments([
        { dayType: primaryDt, location: primaryLoc, timing: primaryTm, minutes: actual },
      ]);
    }
  }

  // Fallback from legacy boolean columns
  const dayType: DayTypeKey = legacy.onLeave
    ? "onLeave"
    : legacy.onHoliday
      ? "onHoliday"
      : "workingDay";
  const location: LocationKey =
    legacy.beyondHoursHome && !legacy.beyondHoursOffice ? "home" : "office";

  if (legacy.beyondHoursOffice || legacy.beyondHoursHome) {
    return breakdownFromSegments([
      { dayType, location, timing: "beyondHours", minutes: actual },
    ]);
  }
  return defaultEffortBreakdown(startMin, endMin, actual, dayType, location);
}

/**
 * Validate that there is at least one segment, each has > 0 minutes,
 * and the sum equals `actualMinutes`.
 */
export function validateEffortBreakdown(
  b: EffortBreakdown,
  actualMinutes: number
): string | null {
  const actual = Math.max(0, Math.round(actualMinutes || 0));
  // Non-work / break entries logged with 0m actual effort don't need split minutes.
  if (actual === 0) return null;
  if (!b.segments || b.segments.length === 0) {
    return "Add at least one effort classification split.";
  }
  let total = 0;
  for (let i = 0; i < b.segments.length; i++) {
    const seg = b.segments[i];
    const mins = Math.round(Number(seg.minutes) || 0);
    if (mins <= 0) {
      return `Split #${i + 1} must have at least 1 minute.`;
    }
    total += mins;
  }
  if (total !== actual) {
    return `Split total (${fmtMinShort(total)}) must equal actual effort (${fmtMinShort(actual)}).`;
  }
  return null;
}

/** Keep legacy boolean columns synchronized with the structured breakdown. */
export function legacyFlagsFromBreakdown(b: EffortBreakdown): {
  onLeave: boolean;
  onHoliday: boolean;
  beyondHoursOffice: boolean;
  beyondHoursHome: boolean;
} {
  return {
    onLeave: b.segments.some((s) => s.dayType === "onLeave" && s.minutes > 0),
    onHoliday: b.segments.some((s) => s.dayType === "onHoliday" && s.minutes > 0),
    beyondHoursOffice: b.segments.some(
      (s) => s.timing === "beyondHours" && s.location === "office" && s.minutes > 0
    ),
    beyondHoursHome: b.segments.some(
      (s) => s.timing === "beyondHours" && s.location === "home" && s.minutes > 0
    ),
  };
}

/** Format a single segment into a readable label. */
export function formatSegmentLabel(s: EffortSegment, includeMinutes = true): string {
  const parts: string[] = [];
  if (s.dayType !== "workingDay") parts.push(DAY_TYPE_LABELS[s.dayType]);
  parts.push(LOCATION_SHORT_LABELS[s.location]);
  parts.push(TIMING_SHORT_LABELS[s.timing]);
  const text = parts.join(" · ");
  return includeMinutes ? `${text} (${fmtMinShort(s.minutes)})` : text;
}

/** Compact per-segment badges for timeline blocks and cards. */
export function breakdownBadges(
  b: EffortBreakdown,
  _actualMinutes: number
): { label: string; group: "dayType" | "location" | "timing" }[] {
  if (_actualMinutes <= 0) return [];
  const segs = b.segments ?? [];
  const multi = segs.length > 1;
  return segs.map((s) => {
    const group: "dayType" | "location" | "timing" =
      s.dayType !== "workingDay" ? "dayType" : s.timing === "beyondHours" ? "timing" : "location";
    return {
      label: formatSegmentLabel(s, multi),
      group,
    };
  });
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

/** Check if an effort breakdown has any segment matching the optional filters. */
export function matchesBreakdownFilters(
  b: EffortBreakdown,
  filters: {
    dayType?: string | null;
    location?: string | null;
    timing?: string | null;
  }
): boolean {
  const hasDayType = Boolean(filters.dayType && filters.dayType in DAY_TYPE_LABELS);
  const hasLocation = Boolean(filters.location && filters.location in LOCATION_LABELS);
  const hasTiming = Boolean(filters.timing && filters.timing in TIMING_LABELS);
  if (!hasDayType && !hasLocation && !hasTiming) return true;

  return (b.segments ?? []).some((s) => {
    if (s.minutes <= 0) return false;
    if (hasDayType && s.dayType !== filters.dayType) return false;
    if (hasLocation && s.location !== filters.location) return false;
    if (hasTiming && s.timing !== filters.timing) return false;
    return true;
  });
}

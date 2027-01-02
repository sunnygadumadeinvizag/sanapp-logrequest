"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiPath } from "sanapp-common-ui";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { DatePicker } from "./DatePicker";
import { ChevronLeft, ChevronRight, Loader2, ExternalLink } from "lucide-react";
import type { EffortBreakdown } from "@/lib/effort-breakdown";

export type StackHoursEntry = {
  id: string;
  source: "REQUEST" | "TASK";
  date: string;
  minutes: number;
  durationMinutes?: number;
  title: string;
  refId: string;
  note: string | null;
  number?: number | null;
  periodKey?: string | null;
  startedAt?: string | null;
  endedAt?: string | null;
  startMin?: number | null;
  endMin?: number | null;
  excludeFromWorkHours?: boolean;
  isEvent?: boolean;
  loggedByUserId?: string | null;
  loggedByName?: string | null;
  isViewerAdded?: boolean;
  isTransferredTask?: boolean;
  createdByName?: string | null;
  effortBreakdown?: EffortBreakdown;
  parentTaskId?: string | null;
  parentTaskTitle?: string | null;
};

export type StackCalendarDay = {
  date: string;
  requestMinutes: number;
  taskMinutes: number;
  totalMinutes: number;
  entries: StackHoursEntry[];
};

type HoursApiResp = {
  from: string;
  to: string;
  totalMinutes: number;
  requestMinutes: number;
  taskMinutes: number;
  nonWorkMinutes?: number;
  byDay: StackCalendarDay[];
};

type RangeMode = "day" | "week" | "month" | "custom";

const PALETTE = [
  "#0f766e", // teal-700
  "#2563eb", // blue-600
  "#d97706", // amber-600
  "#7c3aed", // violet-600
  "#db2777", // pink-600
  "#059669", // emerald-600
  "#dc2626", // red-600
  "#0891b2", // cyan-600
  "#ea580c", // orange-600
  "#4f46e5", // indigo-600
  "#65a30d", // lime-600
  "#9333ea", // purple-600
];

function todayIST(): string {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function shiftDate(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

function monthBounds(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    from: `${month}-01`,
    to: `${month}-${String(lastDay).padStart(2, "0")}`,
  };
}

function enumerateDates(from: string, to: string, maxDays = 62): string[] {
  const out: string[] = [];
  let cur = from;
  for (let i = 0; i < maxDays && cur <= to; i++) {
    out.push(cur);
    cur = shiftDate(cur, 1);
  }
  return out;
}

function fmtMin(m: number): string {
  if (!m) return "0m";
  const h = Math.floor(m / 60);
  const min = m % 60;
  if (h && min) return `${h}h ${min}m`;
  if (h) return `${h}h`;
  return `${min}m`;
}

function fmtDayShort(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  });
}

function entryDisplayName(e: StackHoursEntry): string {
  if (e.source === "REQUEST" && e.number) {
    return `REQ-${String(e.number).padStart(4, "0")} — ${e.title}`;
  }
  return e.parentTaskTitle ? `${e.parentTaskTitle} › ${e.title}` : e.title;
}

function hashColorIndex(key: string): number {
  let h = 0;
  for (let i = 0; i < key.length; i++) {
    h = (h * 31 + key.charCodeAt(i)) | 0;
  }
  return Math.abs(h) % PALETTE.length;
}

export function EffortStackBarsView({
  userId,
  month,
  includeTaskIds = [],
  dayType = "",
  location = "",
  timing = "",
  entryKind = "ALL",
  addedBy = "ALL",
  taskSource = "ALL",
  excludeNonWork: controlledExcludeNonWork,
  refreshKey = 0,
  onSelectDay,
}: {
  userId: string;
  month: string;
  includeTaskIds?: string[];
  dayType?: string;
  location?: string;
  timing?: string;
  entryKind?: "ALL" | "WORK" | "EVENTS";
  addedBy?: "ALL" | "SELF" | "VIEWER";
  taskSource?: "ALL" | "OWN" | "TRANSFERRED";
  excludeNonWork?: boolean;
  refreshKey?: number;
  onSelectDay?: (day: StackCalendarDay) => void;
}) {
  const [rangeMode, setRangeMode] = useState<RangeMode>("week");
  const [anchorDate, setAnchorDate] = useState<string>(todayIST());
  const [customFrom, setCustomFrom] = useState<string>(shiftDate(todayIST(), -6));
  const [customTo, setCustomTo] = useState<string>(todayIST());
  const [internalExcludeNonWork, setInternalExcludeNonWork] = useState(true);
  const excludeNonWork = controlledExcludeNonWork ?? internalExcludeNonWork;
  const setExcludeNonWork = setInternalExcludeNonWork;
  const [showEmptyDays, setShowEmptyDays] = useState(true);
  const [data, setData] = useState<HoursApiResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const includeTaskIdsKey = includeTaskIds.join(",");

  const range = useMemo(() => {
    if (rangeMode === "day") return { from: anchorDate, to: anchorDate };
    if (rangeMode === "week") return { from: shiftDate(anchorDate, -6), to: anchorDate };
    if (rangeMode === "month") return monthBounds(month);
    return customFrom <= customTo
      ? { from: customFrom, to: customTo }
      : { from: customTo, to: customFrom };
  }, [rangeMode, anchorDate, month, customFrom, customTo]);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const qs = new URLSearchParams({
        userId,
        from: range.from,
        to: range.to,
        excludeNonWork: excludeNonWork ? "1" : "0",
      });
      if (includeTaskIdsKey) qs.set("includeTaskIds", includeTaskIdsKey);
      if (dayType) qs.set("dayType", dayType);
      if (location) qs.set("location", location);
      if (timing) qs.set("timing", timing);
      if (entryKind !== "ALL") qs.set("entryKind", entryKind);
      if (addedBy !== "ALL") qs.set("addedBy", addedBy);
      if (taskSource !== "ALL") qs.set("taskSource", taskSource);
      const res = await fetch(apiPath(`/api/hours?${qs}`), { cache: "no-store" });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setErr(d?.error ?? "Could not load effort breakdown.");
        setData(null);
        return;
      }
      setData(await res.json());
    } catch {
      setErr("Network error — please try again.");
    } finally {
      setLoading(false);
    }
  }, [userId, range.from, range.to, excludeNonWork, includeTaskIdsKey, dayType, location, timing, entryKind, addedBy, taskSource, refreshKey]);

  useEffect(() => {
    load();
  }, [load]);

  const handleModeChange = (mode: RangeMode) => {
    setRangeMode(mode);
    setShowEmptyDays(mode === "day" || mode === "week");
  };

  // Build deterministic color map + range legend across all tasks/requests shown
  const { daysToShow, scaleMax, legend, colorMap, ticks } = useMemo(() => {
    const byDayMap = new Map<string, StackCalendarDay>();
    for (const d of data?.byDay ?? []) {
      byDayMap.set(d.date, d);
    }

    const allDates = enumerateDates(range.from, range.to, 62);
    const list: StackCalendarDay[] = allDates
      .map(
        (dt) =>
          byDayMap.get(dt) ?? {
            date: dt,
            requestMinutes: 0,
            taskMinutes: 0,
            totalMinutes: 0,
            entries: [],
          }
      )
      .filter((d) => showEmptyDays || d.totalMinutes > 0 || rangeMode === "day");

    // Assign stable, distinct colors across tasks/requests in the range
    const totalsByKey = new Map<
      string,
      { key: string; source: "REQUEST" | "TASK"; refId: string; label: string; minutes: number }
    >();
    for (const d of list) {
      for (const e of d.entries) {
        const key = `${e.source}:${e.refId}`;
        const cur = totalsByKey.get(key) ?? {
          key,
          source: e.source,
          refId: e.refId,
          label: entryDisplayName(e),
          minutes: 0,
        };
        cur.minutes += e.minutes;
        totalsByKey.set(key, cur);
      }
    }

    const sortedLegend = [...totalsByKey.values()].sort((a, b) => b.minutes - a.minutes);
    const cMap = new Map<string, string>();
    const used = new Set<number>();
    sortedLegend.forEach((item, idx) => {
      if (idx < PALETTE.length) {
        let pick = hashColorIndex(item.key);
        while (used.has(pick)) {
          pick = (pick + 1) % PALETTE.length;
        }
        used.add(pick);
        cMap.set(item.key, PALETTE[pick]);
      } else {
        cMap.set(item.key, PALETTE[idx % PALETTE.length]);
      }
    });

    const maxDay = list.reduce((mx, d) => Math.max(mx, d.totalMinutes), 0);
    // Keep at least an 8h (480m) reference axis so "less effort = shorter bar".
    const maxScale = Math.max(480, Math.ceil(maxDay / 60) * 60);
    const stepHours = maxScale <= 480 ? 2 : maxScale <= 720 ? 2 : 3;
    const axisTicks: number[] = [];
    for (let h = 0; h * 60 <= maxScale; h += stepHours) {
      axisTicks.push(h * 60);
    }
    if (axisTicks[axisTicks.length - 1] !== maxScale) {
      axisTicks.push(maxScale);
    }

    return {
      daysToShow: list,
      scaleMax: maxScale,
      legend: sortedLegend.map((item) => ({
        ...item,
        color: cMap.get(item.key) ?? PALETTE[0],
      })),
      colorMap: cMap,
      ticks: axisTicks,
    };
  }, [data, range.from, range.to, showEmptyDays, rangeMode]);

  const singleDay = rangeMode === "day" ? daysToShow[0] ?? null : null;
  const singleDaySegments = useMemo(() => {
    if (!singleDay) return [];
    const grouped = new Map<
      string,
      { key: string; source: "REQUEST" | "TASK"; refId: string; label: string; minutes: number; color: string }
    >();
    for (const e of singleDay.entries) {
      const key = `${e.source}:${e.refId}`;
      const cur = grouped.get(key) ?? {
        key,
        source: e.source,
        refId: e.refId,
        label: entryDisplayName(e),
        minutes: 0,
        color: colorMap.get(key) ?? PALETTE[0],
      };
      cur.minutes += e.minutes;
      grouped.set(key, cur);
    }
    return [...grouped.values()].sort((a, b) => b.minutes - a.minutes);
  }, [singleDay, colorMap]);

  return (
    <div className="space-y-4">
      {/* Controls */}
      <div className="space-y-3 rounded-lg border bg-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 rounded-md border bg-muted/30 p-0.5">
            {(
              [
                { key: "day", label: "Single Day" },
                { key: "week", label: "7 Days" },
                { key: "month", label: "Selected Month" },
                { key: "custom", label: "Custom Range" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => handleModeChange(opt.key)}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  rangeMode === opt.key
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {rangeMode === "day" && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setAnchorDate(shiftDate(anchorDate, -1))}
                aria-label="Previous day"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <DatePicker value={anchorDate} onChange={setAnchorDate} className="h-8 w-36 text-xs" />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setAnchorDate(shiftDate(anchorDate, 1))}
                aria-label="Next day"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setAnchorDate(todayIST())}
              >
                Today
              </Button>
            </div>
          )}

          {rangeMode === "week" && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setAnchorDate(shiftDate(anchorDate, -7))}
                aria-label="Previous 7 days"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="text-xs font-medium">
                {fmtDayShort(range.from)} – {fmtDayShort(range.to)}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setAnchorDate(shiftDate(anchorDate, 7))}
                aria-label="Next 7 days"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setAnchorDate(todayIST())}
              >
                This Week
              </Button>
            </div>
          )}

          {rangeMode === "custom" && (
            <div className="flex flex-wrap items-end gap-2">
              <div className="space-y-0.5">
                <Label className="text-[10px]">From</Label>
                <DatePicker value={customFrom} onChange={setCustomFrom} className="h-8 w-32 text-xs" />
              </div>
              <div className="space-y-0.5">
                <Label className="text-[10px]">To</Label>
                <DatePicker value={customTo} onChange={setCustomTo} className="h-8 w-32 text-xs" />
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex cursor-pointer items-center gap-2 font-medium">
              <Checkbox
                checked={excludeNonWork}
                onCheckedChange={(v) => setExcludeNonWork(v === true)}
              />
              <span>Exclude non-work / break tasks</span>
            </label>
            {rangeMode !== "day" && (
              <label className="flex cursor-pointer items-center gap-2 font-medium">
                <Checkbox
                  checked={showEmptyDays}
                  onCheckedChange={(v) => setShowEmptyDays(v === true)}
                />
                <span>Show days with 0m effort</span>
              </label>
            )}
          </div>
          <div className="text-muted-foreground">
            Range total:{" "}
            <strong className="text-foreground">{fmtMin(data?.totalMinutes ?? 0)}</strong>
            {" · "}Scale: 0h – {Math.round(scaleMax / 60)}h
          </div>
        </div>
      </div>

      {err && (
        <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
          {err}
        </div>
      )}

      {/* Stacked Bar Chart */}
      <div className="rounded-lg border bg-card p-3 sm:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">Effort Stacked Bars (Length = Actual Effort)</h2>
            <p className="text-[11px] text-muted-foreground">
              Shorter bar means less effort; each colored segment shows the task or request name and effort spent. Click a day to inspect full details.
            </p>
          </div>
        </div>

        {loading && !data ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading effort bars…
          </div>
        ) : daysToShow.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            No effort logged in this date range. Try enabling &ldquo;Show days with 0m effort&rdquo; or pick another range.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-[540px] space-y-2">
              {/* Hour axis */}
              <div className="flex items-end gap-3 text-[10px] font-medium text-muted-foreground">
                <div className="w-32 shrink-0 text-right pr-1">Day / Total</div>
                <div className="relative h-4 flex-1">
                  {ticks.map((t) => {
                    const pct = (t / scaleMax) * 100;
                    const transform =
                      t === 0
                        ? "translateX(0%)"
                        : t === scaleMax
                          ? "translateX(-100%)"
                          : "translateX(-50%)";
                    return (
                      <span
                        key={t}
                        className="absolute bottom-0 whitespace-nowrap"
                        style={{ left: `${pct}%`, transform }}
                      >
                        {t / 60}h
                      </span>
                    );
                  })}
                </div>
              </div>

              {/* Per-day horizontal stacked bars */}
              {daysToShow.map((day) => {
                // Aggregate entries per task/request on this day
                const segMap = new Map<
                  string,
                  { key: string; label: string; minutes: number; durationMinutes: number; color: string }
                >();
                for (const e of day.entries) {
                  if (e.isEvent) continue;
                  const key = `${e.source}:${e.refId}`;
                  const cur = segMap.get(key) ?? {
                    key,
                    label: entryDisplayName(e),
                    minutes: 0,
                    durationMinutes: 0,
                    color: colorMap.get(key) ?? PALETTE[0],
                  };
                  cur.minutes += e.minutes;
                  cur.durationMinutes += e.durationMinutes ?? e.minutes;
                  segMap.set(key, cur);
                }
                const segments = [...segMap.values()].sort((a, b) => b.minutes - a.minutes);
                const dayDuration = day.entries.reduce(
                  (s, e) => s + (e.durationMinutes ?? e.minutes),
                  0
                );
                const barHeight = rangeMode === "day" ? "h-12" : "h-9";

                return (
                  <button
                    key={day.date}
                    type="button"
                    onClick={() => onSelectDay?.(day)}
                    className="group flex w-full items-center gap-3 rounded-md px-1 py-1 text-left transition-colors hover:bg-muted/40"
                  >
                    <div className="w-32 shrink-0 pr-1 text-right">
                      <p className="text-xs font-medium text-foreground">{fmtDayShort(day.date)}</p>
                      <p
                        className={`text-[11px] font-semibold ${
                          day.totalMinutes > 0 ? "text-primary" : "text-muted-foreground"
                        }`}
                      >
                        {fmtMin(day.totalMinutes)}
                        {dayDuration > 0 && dayDuration !== day.totalMinutes ? (
                          <span className="ml-1 font-normal text-muted-foreground">
                            / {fmtMin(dayDuration)}
                          </span>
                        ) : null}
                      </p>
                    </div>

                    <div
                      className={`relative flex ${barHeight} flex-1 items-center overflow-hidden rounded-md border bg-muted/25`}
                    >
                      {/* Subtle hour grid lines */}
                      {ticks.map((t) =>
                        t > 0 && t < scaleMax ? (
                          <div
                            key={t}
                            className="pointer-events-none absolute inset-y-0 w-px bg-border/60"
                            style={{ left: `${(t / scaleMax) * 100}%` }}
                          />
                        ) : null
                      )}

                      {segments.length === 0 ? (
                        <span className="px-2.5 text-[11px] text-muted-foreground/70">
                          No effort logged
                        </span>
                      ) : (
                        segments.map((seg) => {
                          const widthPct = Math.max(1.2, (seg.minutes / scaleMax) * 100);
                          const showFullLabel = widthPct >= 14;
                          const showShortTime = !showFullLabel && widthPct >= 5.5;
                          const titleText =
                            seg.durationMinutes !== seg.minutes
                              ? `${seg.label} — ${fmtMin(seg.minutes)} effort / ${fmtMin(seg.durationMinutes)} duration`
                              : `${seg.label} — ${fmtMin(seg.minutes)}`;
                          return (
                            <div
                              key={seg.key}
                              title={titleText}
                              className="relative flex h-full shrink-0 items-center overflow-hidden border-r border-white/25 px-1.5 text-white transition-opacity group-hover:opacity-95"
                              style={{
                                width: `${widthPct}%`,
                                backgroundColor: seg.color,
                              }}
                            >
                              {showFullLabel ? (
                                <span className="truncate text-[11px] font-medium leading-none drop-shadow-xs">
                                  {seg.label} · {fmtMin(seg.minutes)}
                                </span>
                              ) : showShortTime ? (
                                <span className="truncate text-[10px] font-semibold leading-none">
                                  {fmtMin(seg.minutes)}
                                </span>
                              ) : null}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Single-day proportional list breakdown */}
      {rangeMode === "day" && singleDay && singleDaySegments.length > 0 && (
        <div className="rounded-lg border bg-card p-3 sm:p-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {fmtDayShort(singleDay.date)} — Breakdown by Task / Request ({fmtMin(singleDay.totalMinutes)})
          </h3>
          <div className="space-y-2">
            {singleDaySegments.map((seg) => {
              const pct = singleDay.totalMinutes > 0 ? (seg.minutes / singleDay.totalMinutes) * 100 : 0;
              const href = seg.source === "REQUEST" ? `/requests/${seg.refId}` : `/tasks/${seg.refId}`;
              return (
                <a
                  key={seg.key}
                  href={apiPath(href)}
                  className="block rounded-md border p-2.5 no-underline transition-colors hover:bg-muted/35"
                >
                  <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2 font-medium text-foreground">
                      <span
                        className="inline-block h-3 w-3 shrink-0 rounded-sm"
                        style={{ backgroundColor: seg.color }}
                      />
                      <span className="truncate">{seg.label}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 font-semibold text-foreground">
                      {fmtMin(seg.minutes)} ({Math.round(pct)}%)
                      <ExternalLink className="h-3 w-3 text-muted-foreground" />
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted/40">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${Math.max(2, pct)}%`, backgroundColor: seg.color }}
                    />
                  </div>
                </a>
              );
            })}
          </div>
        </div>
      )}

      {/* Color Legend */}
      {legend.length > 0 && (
        <div className="rounded-lg border bg-card p-3">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Color Legend ({legend.length} task{legend.length === 1 ? "" : "s"} / request{legend.length === 1 ? "" : "s"})
          </p>
          <div className="flex flex-wrap gap-2">
            {legend.map((item) => {
              const href = item.source === "REQUEST" ? `/requests/${item.refId}` : `/tasks/${item.refId}`;
              return (
                <a
                  key={item.key}
                  href={apiPath(href)}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs no-underline transition-colors hover:bg-muted/50"
                  title={`${item.label} — ${fmtMin(item.minutes)}`}
                >
                  <span
                    className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="max-w-[240px] truncate font-medium text-foreground">
                    {item.label}
                  </span>
                  <span className="shrink-0 font-semibold text-muted-foreground">
                    {fmtMin(item.minutes)}
                  </span>
                </a>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

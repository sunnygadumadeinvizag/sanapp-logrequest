"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiPath } from "sanapp-common-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { DatePicker } from "./DatePicker";
import { breakdownBadges, type EffortBreakdown } from "@/lib/effort-breakdown";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Clock,
  Ticket,
  ListTodo,
  CalendarDays,
  BarChart3,
  Pencil,
  X,
} from "lucide-react";
import { EffortStackBarsView } from "./EffortStackBarsView";
import { QuickLogEffortDialog, type QuickEditEffortEntry } from "./QuickLogEffortDialog";

type HoursEntry = {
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
  parentTaskTitle?: string | null;
  isEvent?: boolean;
  excludeFromWorkHours?: boolean;
  loggedByUserId?: string | null;
  loggedByName?: string | null;
  isViewerAdded?: boolean;
  isTransferredTask?: boolean;
  createdByName?: string | null;
  effortBreakdown?: EffortBreakdown;
};

type AvailableTask = {
  id: string;
  title: string;
  excludeFromWorkHours: boolean;
  isEvent?: boolean;
  isTransferred?: boolean;
  parentTaskId?: string | null;
  parentTaskTitle?: string | null;
};

type CalendarDay = {
  date: string;
  requestMinutes: number;
  taskMinutes: number;
  totalMinutes: number;
  entries: HoursEntry[];
};

type CalResp = {
  month: string;
  userId: string;
  days: CalendarDay[];
  monthMinutes: number;
  monthMinutesLabel: string;
  monthDurationMinutes?: number;
  monthDurationLabel?: string;
  requestMinutes: number;
  taskMinutes: number;
  nonWorkMinutes?: number;
  availableTasks?: AvailableTask[];
};

type Person = { id: string; name: string; username: string; role: string };

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function fmtMin(m: number) {
  if (!m) return "0m";
  const h = Math.floor(m / 60);
  const min = m % 60;
  if (h && min) return `${h}h ${min}m`;
  if (h) return `${h}h`;
  return `${min}m`;
}

function fmtSlotClock(min: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(min)));
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
}

export function HoursCalendarClient({
  meId,
  canViewOthers = false,
  people = [],
  initialMonth,
  viewUserId,
  title,
  initialView = "month",
}: {
  meId: string;
  canViewOthers?: boolean;
  people?: Person[];
  initialMonth?: string;
  viewUserId?: string;
  title?: string;
  initialView?: "month" | "effort";
}) {
  const [viewMode, setViewMode] = useState<"month" | "effort">(initialView);
  const [month, setMonth] = useState(
    initialMonth || new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 7)
  );
  const [userId, setUserId] = useState(viewUserId || meId);
  const [data, setData] = useState<CalResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<CalendarDay | null>(null);
  const [editingEntry, setEditingEntry] = useState<QuickEditEffortEntry | null>(null);
  const [stackRefreshKey, setStackRefreshKey] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [dayType, setDayType] = useState("");
  const [location, setLocation] = useState("");
  const [timing, setTiming] = useState("");
  const [entryKind, setEntryKind] = useState<"ALL" | "WORK" | "EVENTS">("ALL");
  const [addedBy, setAddedBy] = useState<"ALL" | "SELF" | "VIEWER">("ALL");
  const [taskSource, setTaskSource] = useState<"ALL" | "OWN" | "TRANSFERRED">("ALL");
  const [excludeNonWork, setExcludeNonWork] = useState(true);

  const load = useCallback(async (): Promise<CalResp | null> => {
    setLoading(true);
    setErr(null);
    try {
      const qs = new URLSearchParams({ month, userId });
      qs.set("excludeNonWork", excludeNonWork ? "1" : "0");
      if (selectedTaskIds.length > 0) qs.set("includeTaskIds", selectedTaskIds.join(","));
      if (dayType) qs.set("dayType", dayType);
      if (location) qs.set("location", location);
      if (timing) qs.set("timing", timing);
      if (entryKind !== "ALL") qs.set("entryKind", entryKind);
      if (addedBy !== "ALL") qs.set("addedBy", addedBy);
      if (taskSource !== "ALL") qs.set("taskSource", taskSource);
      const res = await fetch(apiPath(`/api/hours/calendar?${qs}`), { cache: "no-store" });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setErr(d?.error ?? "Could not load calendar");
        setData(null);
        return null;
      }
      const next: CalResp = await res.json();
      setData(next);
      return next;
    } catch {
      setErr("network");
      return null;
    } finally {
      setLoading(false);
    }
  }, [month, userId, excludeNonWork, selectedTaskIds, dayType, location, timing, entryKind, addedBy, taskSource]);

  useEffect(() => {
    load();
  }, [load]);

  const weeks = useMemo(() => {
    if (!data || data.days.length === 0) return [];
    const first = new Date(`${data.days[0].date}T00:00:00Z`);
    const pad = first.getUTCDay();
    const cells: (CalendarDay | null)[] = [
      ...Array.from({ length: pad }, () => null),
      ...data.days,
    ];
    while (cells.length % 7 !== 0) cells.push(null);
    const out: (CalendarDay | null)[][] = [];
    for (let i = 0; i < cells.length; i += 7) out.push(cells.slice(i, i + 7));
    return out;
  }, [data]);

  const today = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

  return (
    <div className="space-y-4">
      {(err) && (
        <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
          {err}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-md border bg-muted/30 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("month")}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors ${
                viewMode === "month"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <CalendarDays className="h-3.5 w-3.5" /> Month Grid
            </button>
            <button
              type="button"
              onClick={() => setViewMode("effort")}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors ${
                viewMode === "effort"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" /> Stacked Effort Bars
            </button>
          </div>
          {canViewOthers && people.length > 0 && (
            <div className="w-56 max-w-full">
              <SearchableSelect
                aria-label="View person"
                value={userId}
                onValueChange={setUserId}
                options={people.map((p) => ({
                  value: p.id,
                  label: p.id === meId ? `You — ${p.name}` : p.name,
                }))}
                placeholder="Select person..."
                searchPlaceholder="Search person..."
                className="h-9 text-sm"
              />
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-[8rem] text-center text-sm font-medium">{monthLabel(month)}</span>
          <Button size="sm" variant="outline" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="hc-from" className="text-xs">From</Label>
          <DatePicker id="hc-from" value={from} onChange={setFrom} className="h-8 text-xs" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="hc-to" className="text-xs">To</Label>
          <DatePicker id="hc-to" value={to} onChange={setTo} className="h-8 text-xs" />
        </div>
        <a
          href={apiPath(
            `/hours${userId !== meId ? `?user=${userId}` : ""}${from ? `&from=${from}` : ""}${to ? `&to=${to}` : ""}`
          )}
          className="iipe-btn !py-1.5 text-xs"
        >
          <Clock className="mr-1 inline h-3.5 w-3.5" /> Summary
        </a>
        {title && <span className="text-xs text-muted-foreground">{title}</span>}
      </div>

      {/* Filter bar: individual/selected tasks, day type, location, timing */}
      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
        <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border bg-background px-3 text-xs font-medium">
          <Checkbox
            checked={excludeNonWork}
            onCheckedChange={(v) => setExcludeNonWork(v === true)}
          />
          <span>Exclude non-work / break tasks</span>
        </label>
        <div className="w-40 space-y-1">
          <Label className="text-[11px]">Day Type</Label>
          <SearchableSelect
            value={dayType}
            onValueChange={setDayType}
            options={[
              { value: "", label: "All day types" },
              { value: "workingDay", label: "Working Day" },
              { value: "onLeave", label: "On Leave" },
              { value: "onHoliday", label: "On Holiday" },
            ]}
            placeholder="All day types"
            searchPlaceholder="Search day type..."
            className="h-9 text-xs"
          />
        </div>
        <div className="w-48 space-y-1">
          <Label className="text-[11px]">Location</Label>
          <SearchableSelect
            value={location}
            onValueChange={setLocation}
            options={[
              { value: "", label: "All locations" },
              { value: "office", label: "From Office" },
              { value: "home", label: "From Home" },
              { value: "away", label: "Away from Office & Home" },
            ]}
            placeholder="All locations"
            searchPlaceholder="Search location..."
            className="h-9 text-xs"
          />
        </div>
        <div className="w-56 space-y-1">
          <Label className="text-[11px]">Timing</Label>
          <SearchableSelect
            value={timing}
            onValueChange={setTiming}
            options={[
              { value: "", label: "All timings" },
              { value: "officeHours", label: "During Office Hours (09:00–18:00)" },
              { value: "beyondHours", label: "Beyond Office Hours" },
            ]}
            placeholder="All timings"
            searchPlaceholder="Search timing..."
            className="h-9 text-xs"
          />
        </div>
        <div className="w-56 space-y-1">
          <Label className="text-[11px]">Show</Label>
          <SearchableSelect
            value={entryKind}
            onValueChange={(v) => setEntryKind((v || "ALL") as "ALL" | "WORK" | "EVENTS")}
            options={[
              { value: "ALL", label: "Work & Events" },
              { value: "WORK", label: "Work Efforts Only" },
              { value: "EVENTS", label: "Events Only (Leave, Entry/Exit)" },
            ]}
            placeholder="Work & Events"
            searchPlaceholder="Search..."
            className="h-9 text-xs"
          />
        </div>
        <div className="w-52 space-y-1">
          <Label className="text-[11px]">Added By</Label>
          <SearchableSelect
            value={addedBy}
            onValueChange={(v) => setAddedBy((v || "ALL") as "ALL" | "SELF" | "VIEWER")}
            options={[
              { value: "ALL", label: "Both — User & Viewer" },
              { value: "SELF", label: "Added by User only" },
              { value: "VIEWER", label: "Added by Viewer only" },
            ]}
            placeholder="Both — User & Viewer"
            searchPlaceholder="Search..."
            className="h-9 text-xs"
          />
        </div>
        <div className="w-48 space-y-1">
          <Label className="text-[11px]">Task Source</Label>
          <SearchableSelect
            value={taskSource}
            onValueChange={(v) => setTaskSource((v || "ALL") as "ALL" | "OWN" | "TRANSFERRED")}
            options={[
              { value: "ALL", label: "All Tasks" },
              { value: "OWN", label: "Own Tasks" },
              { value: "TRANSFERRED", label: "Transferred Tasks" },
            ]}
            placeholder="All Tasks"
            searchPlaceholder="Search..."
            className="h-9 text-xs"
          />
        </div>
        {data?.availableTasks && data.availableTasks.length > 0 && (
          <div className="w-64 space-y-1">
            <Label className="text-[11px]">Filter by task(s)</Label>
            <SearchableSelect
              value=""
              onValueChange={(id) => {
                if (id && !selectedTaskIds.includes(id)) {
                  setSelectedTaskIds((prev) => [...prev, id]);
                }
              }}
              options={data.availableTasks
                .filter((t) => !selectedTaskIds.includes(t.id))
                .map((t) => ({
                  value: t.id,
                  label: `${t.parentTaskTitle ? `${t.parentTaskTitle} › ` : ""}${t.title}${t.excludeFromWorkHours ? " (Break)" : ""}`,
                }))}
              placeholder="+ Select task to filter…"
              searchPlaceholder="Search tasks..."
              className="h-9 text-xs"
            />
          </div>
        )}
        {selectedTaskIds.length > 0 && (
          <div className="flex w-full flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] text-muted-foreground">Showing tasks:</span>
            {selectedTaskIds.map((tid) => {
              const t = data?.availableTasks?.find((x) => x.id === tid);
              return (
                <Badge key={tid} variant="secondary" className="gap-1 pr-1 text-[11px] font-normal">
                  {t?.parentTaskTitle ? `${t.parentTaskTitle} › ` : ""}
                  {t?.title ?? tid}
                  <button
                    type="button"
                    onClick={() => setSelectedTaskIds((prev) => prev.filter((x) => x !== tid))}
                    className="rounded-full p-0.5 hover:bg-muted-foreground/20"
                    aria-label="Remove task filter"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              );
            })}
            <button
              type="button"
              onClick={() => setSelectedTaskIds([])}
              className="text-[11px] text-primary hover:underline"
            >
              Clear tasks
            </button>
          </div>
        )}
      </div>

      {viewMode === "effort" ? (
        <EffortStackBarsView
          userId={userId}
          month={month}
          includeTaskIds={selectedTaskIds}
          dayType={dayType}
          location={location}
          timing={timing}
          entryKind={entryKind}
          addedBy={addedBy}
          taskSource={taskSource}
          excludeNonWork={excludeNonWork}
          refreshKey={stackRefreshKey}
          onSelectDay={(d) => setSelected(d)}
        />
      ) : (
        <div className="rounded-lg border bg-card p-3 sm:p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
          <div className="flex flex-wrap gap-3">
            <span className="text-muted-foreground">
              Effort:{" "}
              <span className="font-semibold text-foreground">
                {data ? data.monthMinutesLabel || fmtMin(data.monthMinutes) : "—"}
              </span>
            </span>
            {data && (data.monthDurationMinutes ?? 0) > 0 && (
              <span className="text-muted-foreground">
                Duration:{" "}
                <span className="font-semibold text-foreground">
                  {data.monthDurationLabel || fmtMin(data.monthDurationMinutes ?? 0)}
                </span>
              </span>
            )}
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Ticket className="h-3.5 w-3.5" /> Requests {data ? fmtMin(data.requestMinutes) : "—"}
            </span>
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <ListTodo className="h-3.5 w-3.5" /> Tasks {data ? fmtMin(data.taskMinutes) : "—"}
            </span>
            {selectedTaskIds.length > 0 && (
              <Badge variant="outline" className="text-[10px]">
                {selectedTaskIds.length} task{selectedTaskIds.length === 1 ? "" : "s"} selected
              </Badge>
            )}
          </div>
          <span className="flex flex-wrap gap-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-primary/70" /> Request
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-emerald-600/70" /> Task
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-violet-500/70" /> Event
            </span>
          </span>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-muted-foreground">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
            <div key={d} className="py-1">{d}</div>
          ))}
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </div>
        ) : (
          <div className="space-y-1">
            {weeks.map((week, wi) => (
              <div key={wi} className="grid grid-cols-7 gap-1">
                {week.map((day, di) => {
                  if (!day) return <div key={di} className="min-h-[3.5rem]" />;
                  const dayNum = Number(day.date.slice(8, 10));
                  const isToday = day.date === today;
                  const has = day.totalMinutes > 0;
                  const dayEvents = day.entries.filter((e) => e.isEvent);
                  const hasAny = has || dayEvents.length > 0;
                  const dayDuration = day.entries
                    .filter((e) => !e.isEvent)
                    .reduce((s, e) => s + (e.durationMinutes ?? e.minutes), 0);
                  return (
                    <button
                      key={day.date}
                      type="button"
                      onClick={() => setSelected(day)}
                      className={`min-h-[4rem] rounded-md border p-1 text-left transition hover:border-primary/60 hover:bg-muted/40 ${
                        has
                          ? day.requestMinutes > 0 && day.taskMinutes > 0
                            ? "border-primary/50 bg-primary/10"
                            : day.taskMinutes > 0
                              ? "border-emerald-600/40 bg-emerald-600/10"
                              : "border-primary/50 bg-primary/10"
                          : dayEvents.length > 0
                            ? "border-violet-300 bg-violet-50/60 dark:border-violet-800 dark:bg-violet-950/30"
                            : "border-transparent"
                      } ${isToday ? "ring-2 ring-primary" : ""}`}
                      aria-label={`${day.date}, ${fmtMin(day.totalMinutes)}`}
                    >
                      <div className="text-xs font-medium">{dayNum}</div>
                      {has && (
                        <span className="mt-0.5 block text-[10px] font-semibold text-primary">
                          {fmtMin(day.totalMinutes)}
                        </span>
                      )}
                      {has && dayDuration > 0 && dayDuration !== day.totalMinutes && (
                        <span className="block text-[9px] text-muted-foreground">
                          Dur {fmtMin(dayDuration)}
                        </span>
                      )}
                      {day.requestMinutes > 0 && (
                        <span className="block text-[9px] text-muted-foreground">
                          R {fmtMin(day.requestMinutes)}
                        </span>
                      )}
                      {day.taskMinutes > 0 && (
                        <span className="block text-[9px] text-emerald-700">
                          T {fmtMin(day.taskMinutes)}
                        </span>
                      )}
                      {dayEvents.slice(0, 2).map((ev) => (
                        <span
                          key={ev.id}
                          className="mt-0.5 block truncate rounded bg-violet-100 px-1 py-0.5 text-[9px] font-medium text-violet-800 dark:bg-violet-900/50 dark:text-violet-200"
                          title={ev.startMin !== null && ev.startMin !== undefined ? `${ev.title} (${fmtSlotClock(ev.startMin)})` : ev.title}
                        >
                          {ev.title}
                          {ev.startMin !== null && ev.startMin !== undefined
                            ? ` ${fmtSlotClock(ev.startMin)}`
                            : ""}
                        </span>
                      ))}
                      {dayEvents.length > 2 && (
                        <span className="block text-[9px] font-medium text-violet-700 dark:text-violet-300">
                          +{dayEvents.length - 2} event{dayEvents.length - 2 === 1 ? "" : "s"}
                        </span>
                      )}
                      {!hasAny && null}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
      )}

      <Dialog open={selected !== null} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent className="w-[calc(100vw-2rem)] max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4" />
              {selected?.date}
            </DialogTitle>
            <DialogDescription>
              {selected
                ? (() => {
                    const dur = selected.entries.reduce(
                      (s, e) => s + (e.durationMinutes ?? e.minutes),
                      0
                    );
                    return `${fmtMin(selected.totalMinutes)} effort${dur > 0 && dur !== selected.totalMinutes ? ` · ${fmtMin(dur)} duration` : ""} · ${fmtMin(selected.requestMinutes)} requests · ${fmtMin(selected.taskMinutes)} tasks`;
                  })()
                : ""}
            </DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="space-y-2">
              {selected.entries.length === 0 ? (
                <p className="text-sm text-muted-foreground">No hours logged this day.</p>
              ) : (
                selected.entries.map((e) => {
                  const slotDur = e.durationMinutes ?? e.minutes;
                  const badges = e.effortBreakdown ? breakdownBadges(e.effortBreakdown, e.minutes) : [];
                  return (
                    <div
                      key={e.id}
                      className="rounded-md border p-3 text-sm"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {e.isEvent ? (
                              <Badge variant="secondary" className="border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-200">
                                Event
                              </Badge>
                            ) : (
                              <Badge variant={e.source === "REQUEST" ? "outline" : "default"}>
                                {e.source === "REQUEST" ? "Request" : "Task"}
                              </Badge>
                            )}
                            {e.isViewerAdded && (
                              <Badge variant="secondary" className="border-amber-200 bg-amber-50 text-amber-800 text-[10px] dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                                Added by Viewer{e.loggedByName ? `: ${e.loggedByName}` : ""}
                              </Badge>
                            )}
                            {e.isTransferredTask && (
                              <Badge variant="secondary" className="border-blue-200 bg-blue-50 text-blue-800 text-[10px] dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200">
                                Transferred{e.createdByName ? ` · ${e.createdByName}` : ""}
                              </Badge>
                            )}
                            <span className="font-medium">
                              {e.source === "REQUEST" && e.number
                                ? `REQ-${String(e.number).padStart(4, "0")} — `
                                : e.parentTaskTitle
                                  ? `${e.parentTaskTitle} › `
                                  : ""}
                              {e.title}
                            </span>
                          </div>
                          {e.note && (
                            <p className="mt-1 text-xs text-muted-foreground">{e.note}</p>
                          )}
                          {e.isEvent ? (
                            <p className="mt-0.5 text-[11px] text-violet-700 dark:text-violet-300">
                              {e.startMin !== null && e.startMin !== undefined
                                ? `Event time: ${fmtSlotClock(e.startMin)}`
                                : "All-day event"}
                            </p>
                          ) : (e.startMin !== null && e.startMin !== undefined && e.endMin !== null && e.endMin !== undefined) ? (
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              Window: {fmtSlotClock(e.startMin)}–{fmtSlotClock(e.endMin)} · Duration {fmtMin(slotDur)}
                            </p>
                          ) : e.startedAt ? (
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {new Date(e.startedAt).toLocaleTimeString("en-IN", {
                                hour: "2-digit",
                                minute: "2-digit",
                                timeZone: "Asia/Kolkata",
                              })}
                              {e.endedAt &&
                                ` – ${new Date(e.endedAt).toLocaleTimeString("en-IN", {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                  timeZone: "Asia/Kolkata",
                                })}`}
                              {slotDur > 0 ? ` · Duration ${fmtMin(slotDur)}` : ""}
                            </p>
                          ) : null}
                          {badges.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {badges.map((b, bi) => (
                                <Badge key={bi} variant="secondary" className="px-1.5 py-0 text-[10px] font-normal">
                                  {b.label}
                                </Badge>
                              ))}
                            </div>
                          )}
                          {e.periodKey && (
                            <p className="mt-0.5 text-[11px] text-muted-foreground">Period {e.periodKey}</p>
                          )}
                        </div>
                        <div className="shrink-0 text-right">
                          {e.isEvent ? (
                            <span className="block text-xs font-medium text-violet-700 dark:text-violet-300">
                              {e.startMin !== null && e.startMin !== undefined
                                ? fmtSlotClock(e.startMin)
                                : "All day"}
                            </span>
                          ) : (
                            <>
                              <span className="block text-sm font-semibold">{fmtMin(e.minutes)}</span>
                              <span className="block text-[10px] text-muted-foreground">effort</span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2">
                        <a
                          href={apiPath(
                            e.source === "REQUEST" ? `/requests/${e.refId}` : `/tasks/${e.refId}`
                          )}
                          className="text-xs text-primary hover:underline"
                        >
                          Open {e.source === "REQUEST" ? "request" : "task"} →
                        </a>
                        {userId === meId && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2.5 text-xs"
                            onClick={() => {
                              const isoToIstMin = (iso?: string | null): number | null => {
                                if (!iso) return null;
                                const d = new Date(iso);
                                if (Number.isNaN(d.getTime())) return null;
                                const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
                                return ist.getUTCHours() * 60 + ist.getUTCMinutes();
                              };
                              const displayTitle =
                                e.source === "REQUEST" && e.number
                                  ? `REQ-${String(e.number).padStart(4, "0")} — ${e.title}`
                                  : e.parentTaskTitle
                                    ? `${e.parentTaskTitle} › ${e.title}`
                                    : e.title;
                              setEditingEntry({
                                id: e.id,
                                source: e.source,
                                refId: e.refId,
                                title: displayTitle,
                                date: e.date || selected.date,
                                startMin: e.startMin ?? isoToIstMin(e.startedAt),
                                endMin: e.endMin ?? isoToIstMin(e.endedAt),
                                minutes: e.minutes,
                                note: e.note,
                                isEvent: e.isEvent,
                                excludeFromWorkHours: e.excludeFromWorkHours,
                                effortBreakdown: e.effortBreakdown,
                              });
                            }}
                          >
                            <Pencil className="mr-1 h-3 w-3" /> Edit
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <QuickLogEffortDialog
        open={editingEntry !== null}
        onOpenChange={(o) => !o && setEditingEntry(null)}
        task={null}
        editingEntry={editingEntry}
        users={[]}
        onSaved={async () => {
          const prevDate = selected?.date;
          const fresh = await load();
          setStackRefreshKey((k) => k + 1);
          if (fresh && prevDate) {
            const updatedDay = fresh.days.find((d) => d.date === prevDate) ?? null;
            setSelected(updatedDay);
          } else {
            setSelected(null);
          }
        }}
      />
    </div>
  );
}

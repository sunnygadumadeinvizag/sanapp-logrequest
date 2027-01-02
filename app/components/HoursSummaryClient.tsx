"use client";

import { useCallback, useEffect, useState } from "react";
import { apiPath } from "sanapp-common-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { DatePicker } from "./DatePicker";
import { PaginationBar } from "./PaginationBar";
import { Loader2, Ticket, ListTodo, RefreshCw, Download, X } from "lucide-react";
import type { BreakdownTotals } from "@/lib/effort-breakdown";

type HoursEntry = {
  id: string;
  source: "REQUEST" | "TASK";
  date: string;
  minutes: number;
  title: string;
  refId: string;
  note: string | null;
  number?: number | null;
  periodKey?: string | null;
  parentTaskId?: string | null;
  parentTaskTitle?: string | null;
  isEvent?: boolean;
  startMin?: number | null;
  isViewerAdded?: boolean;
  loggedByName?: string | null;
  isTransferredTask?: boolean;
  createdByName?: string | null;
};

type DayRow = {
  date: string;
  requestMinutes: number;
  taskMinutes: number;
  totalMinutes: number;
  entries: HoursEntry[];
};

type Summary = {
  userId: string;
  name: string;
  username: string;
  role: string;
  from: string;
  to: string;
  requestMinutes: number;
  taskMinutes: number;
  totalMinutes: number;
  nonWorkMinutes?: number;
  totalMinutesLabel: string;
  requestMinutesLabel: string;
  taskMinutesLabel: string;
  nonWorkMinutesLabel?: string;
  breakdown?: BreakdownTotals;
  activeDays: number;
  sessions: number;
  taskLogs: number;
  availableTasks?: Array<{
    id: string;
    title: string;
    excludeFromWorkHours: boolean;
    parentTaskId?: string | null;
    parentTaskTitle?: string | null;
  }>;
  byDay: DayRow[];
  byRequest: Array<{ id: string; number: number; title: string; minutes: number; sessions: number }>;
  byTask: Array<{
    id: string;
    title: string;
    minutes: number;
    logs: number;
    parentTaskId?: string | null;
    parentTaskTitle?: string | null;
  }>;
  byMainTask?: Array<{
    id: string;
    title: string;
    totalMinutes: number;
    directMinutes: number;
    subTaskMinutes: number;
    logs: number;
    subTasks: Array<{ id: string; title: string; minutes: number; logs: number }>;
  }>;
  entries: HoursEntry[];
  canViewOthers?: boolean;
};

type Person = { id: string; name: string; username: string; role: string };

function fmtMin(m: number) {
  if (!m) return "0m";
  const h = Math.floor(m / 60);
  const min = m % 60;
  if (h && min) return `${h}h ${min}m`;
  if (h) return `${h}h`;
  return `${min}m`;
}

export function HoursSummaryClient({
  meId,
  canViewOthers = false,
  people = [],
  initialUserId,
  initialFrom,
  initialTo,
}: {
  meId: string;
  canViewOthers?: boolean;
  people?: Person[];
  initialUserId?: string;
  initialFrom?: string;
  initialTo?: string;
}) {
  const [userId, setUserId] = useState(initialUserId || meId);
  const [from, setFrom] = useState(initialFrom || "");
  const [to, setTo] = useState(initialTo || "");
  const [excludeNonWork, setExcludeNonWork] = useState(true);
  const [includeTaskIds, setIncludeTaskIds] = useState<string[]>([]);
  const [excludeTaskIds, setExcludeTaskIds] = useState<string[]>([]);
  const [dayType, setDayType] = useState("");
  const [location, setLocation] = useState("");
  const [timing, setTiming] = useState("");
  const [entryKind, setEntryKind] = useState<"ALL" | "WORK" | "EVENTS">("ALL");
  const [addedBy, setAddedBy] = useState<"ALL" | "SELF" | "VIEWER">("ALL");
  const [taskSource, setTaskSource] = useState<"ALL" | "OWN" | "TRANSFERRED">("ALL");
  const [data, setData] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reqPage, setReqPage] = useState(1);
  const [taskPage, setTaskPage] = useState(1);
  const [dayPage, setDayPage] = useState(1);
  const [entryPage, setEntryPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    setBusy(true);
    try {
      const qs = new URLSearchParams();
      if (userId) qs.set("userId", userId);
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      qs.set("excludeNonWork", excludeNonWork ? "1" : "0");
      if (includeTaskIds.length > 0) qs.set("includeTaskIds", includeTaskIds.join(","));
      if (excludeTaskIds.length > 0) qs.set("excludeTaskIds", excludeTaskIds.join(","));
      if (dayType) qs.set("dayType", dayType);
      if (location) qs.set("location", location);
      if (timing) qs.set("timing", timing);
      if (entryKind !== "ALL") qs.set("entryKind", entryKind);
      if (addedBy !== "ALL") qs.set("addedBy", addedBy);
      if (taskSource !== "ALL") qs.set("taskSource", taskSource);
      const res = await fetch(apiPath(`/api/hours?${qs}`), { cache: "no-store" });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setErr(d?.error ?? "Could not load hours");
        setData(null);
        return;
      }
      setData(await res.json());
    } catch {
      setErr("network");
    } finally {
      setLoading(false);
      setBusy(false);
    }
  }, [userId, from, to, excludeNonWork, includeTaskIds, excludeTaskIds, dayType, location, timing, entryKind, addedBy, taskSource]);

  const exportQs = (() => {
    const qs = new URLSearchParams();
    if (userId) qs.set("userId", userId);
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
    qs.set("excludeNonWork", excludeNonWork ? "1" : "0");
    if (includeTaskIds.length > 0) qs.set("includeTaskIds", includeTaskIds.join(","));
    if (excludeTaskIds.length > 0) qs.set("excludeTaskIds", excludeTaskIds.join(","));
    if (dayType) qs.set("dayType", dayType);
    if (location) qs.set("location", location);
    if (timing) qs.set("timing", timing);
    if (entryKind !== "ALL") qs.set("entryKind", entryKind);
    if (addedBy !== "ALL") qs.set("addedBy", addedBy);
    if (taskSource !== "ALL") qs.set("taskSource", taskSource);
    return qs.toString();
  })();

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-4">
      {err && (
        <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
          {err}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        {canViewOthers && people.length > 0 && (
          <div className="w-56 space-y-1">
            <Label htmlFor="hs-user" className="text-xs">Person</Label>
            <SearchableSelect
              id="hs-user"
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
        <div className="space-y-1">
          <Label htmlFor="hs-from" className="text-xs">From</Label>
          <DatePicker id="hs-from" value={from} onChange={setFrom} className="h-9" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="hs-to" className="text-xs">To</Label>
          <DatePicker id="hs-to" value={to} onChange={setTo} className="h-9" />
        </div>
        <Button size="sm" variant="outline" onClick={load} disabled={busy}>
          {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1 h-3.5 w-3.5" />}
          Refresh
        </Button>
        <a
          href={apiPath(`/api/hours/export?${exportQs}`)}
          className="inline-flex h-8 items-center rounded-md border bg-background px-3 text-xs font-medium hover:bg-muted"
        >
          <Download className="mr-1 h-3.5 w-3.5" /> Export Excel
        </a>
      </div>

      {/* 3-Level & Non-Work Filters */}
      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
        <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border bg-background px-3 text-xs font-medium">
          <Checkbox
            checked={excludeNonWork}
            onCheckedChange={(v) => setExcludeNonWork(v === true)}
          />
          <span>Exclude non-work / break tasks (Lunch, Breakfast)</span>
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
          <div className="w-60 space-y-1">
            <Label className="text-[11px]">Filter by task(s)</Label>
            <SearchableSelect
              value=""
              onValueChange={(id) => {
                if (id && !includeTaskIds.includes(id)) {
                  setIncludeTaskIds((prev) => [...prev, id]);
                }
              }}
              options={data.availableTasks
                .filter((t) => !includeTaskIds.includes(t.id))
                .map((t) => ({
                  value: t.id,
                  label: `${t.parentTaskTitle ? `${t.parentTaskTitle} › ` : ""}${t.title}${t.excludeFromWorkHours ? " (Break)" : ""}`,
                }))}
              placeholder="+ Select task…"
              searchPlaceholder="Search tasks to include..."
              className="h-9 text-xs"
            />
          </div>
        )}
        {data?.availableTasks && data.availableTasks.length > 0 && (
          <div className="w-56 space-y-1">
            <Label className="text-[11px]">Exclude specific task</Label>
            <SearchableSelect
              value=""
              onValueChange={(id) => {
                if (id && !excludeTaskIds.includes(id)) {
                  setExcludeTaskIds((prev) => [...prev, id]);
                }
              }}
              options={data.availableTasks
                .filter((t) => !excludeTaskIds.includes(t.id))
                .map((t) => ({
                  value: t.id,
                  label: `${t.parentTaskTitle ? `${t.parentTaskTitle} › ` : ""}${t.title}${t.excludeFromWorkHours ? " (Break)" : ""}`,
                }))}
              placeholder="+ Exclude task…"
              searchPlaceholder="Search tasks to exclude..."
              className="h-9 text-xs"
            />
          </div>
        )}
        {includeTaskIds.length > 0 && (
          <div className="flex w-full flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] text-muted-foreground">Showing tasks:</span>
            {includeTaskIds.map((tid) => {
              const t = data?.availableTasks?.find((x) => x.id === tid);
              return (
                <Badge key={tid} variant="default" className="gap-1 pr-1 text-[11px] font-normal">
                  {t?.parentTaskTitle ? `${t.parentTaskTitle} › ` : ""}
                  {t?.title ?? tid}
                  <button
                    type="button"
                    onClick={() => setIncludeTaskIds((prev) => prev.filter((x) => x !== tid))}
                    className="rounded-full p-0.5 hover:bg-primary-foreground/20"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              );
            })}
            <button
              type="button"
              onClick={() => setIncludeTaskIds([])}
              className="text-[11px] text-primary hover:underline"
            >
              Clear tasks
            </button>
          </div>
        )}
        {excludeTaskIds.length > 0 && (
          <div className="flex w-full flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] text-muted-foreground">Excluded:</span>
            {excludeTaskIds.map((tid) => {
              const t = data?.availableTasks?.find((x) => x.id === tid);
              return (
                <Badge key={tid} variant="secondary" className="gap-1 pr-1 text-[11px] font-normal">
                  {t?.title ?? tid}
                  <button
                    type="button"
                    onClick={() => setExcludeTaskIds((prev) => prev.filter((x) => x !== tid))}
                    className="rounded-full p-0.5 hover:bg-muted-foreground/20"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              );
            })}
          </div>
        )}
      </div>

      {loading && !data ? (
        <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading hours…
        </div>
      ) : data ? (
        <>
          <div className="rounded-lg border bg-card p-4">
            <p className="text-sm font-semibold">{data.name}</p>
            <p className="text-xs text-muted-foreground">
              @{data.username} · {data.role} · {data.from} → {data.to}
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border bg-card p-4">
              <p className="text-xs text-muted-foreground">Total hours</p>
              <p className="mt-1 text-2xl font-bold">{data.totalMinutesLabel || fmtMin(data.totalMinutes)}</p>
            </div>
            <div className="rounded-lg border bg-card p-4">
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <Ticket className="h-3.5 w-3.5" /> Request hours
              </p>
              <p className="mt-1 text-2xl font-bold text-primary">
                {data.requestMinutesLabel || fmtMin(data.requestMinutes)}
              </p>
              <p className="text-[11px] text-muted-foreground">{data.sessions} sessions</p>
            </div>
            <div className="rounded-lg border bg-card p-4">
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <ListTodo className="h-3.5 w-3.5" /> Task hours
              </p>
              <p className="mt-1 text-2xl font-bold text-emerald-700">
                {data.taskMinutesLabel || fmtMin(data.taskMinutes)}
              </p>
              <p className="text-[11px] text-muted-foreground">{data.taskLogs} completed logs</p>
            </div>
            <div className="rounded-lg border bg-card p-4">
              <p className="text-xs text-muted-foreground">Active days</p>
              <p className="mt-1 text-2xl font-bold">{data.activeDays}</p>
              {(data.nonWorkMinutes ?? 0) > 0 && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">
                  Break / non-work: {data.nonWorkMinutesLabel || fmtMin(data.nonWorkMinutes ?? 0)}
                  {excludeNonWork ? " (excluded)" : " (included)"}
                </p>
              )}
            </div>
          </div>

          {data.breakdown && (
            <div className="grid gap-3 rounded-lg border bg-card p-3 sm:grid-cols-3">
              <div className="text-xs">
                <p className="font-semibold uppercase tracking-wide text-muted-foreground text-[10px]">
                  Day Type
                </p>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                  <span>Working: <strong>{fmtMin(data.breakdown.workingDay)}</strong></span>
                  <span>Leave: <strong>{fmtMin(data.breakdown.onLeave)}</strong></span>
                  <span>Holiday: <strong>{fmtMin(data.breakdown.onHoliday)}</strong></span>
                </div>
              </div>
              <div className="text-xs sm:border-l sm:pl-3">
                <p className="font-semibold uppercase tracking-wide text-muted-foreground text-[10px]">
                  Location
                </p>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                  <span>Office: <strong>{fmtMin(data.breakdown.office)}</strong></span>
                  <span>Home: <strong>{fmtMin(data.breakdown.home)}</strong></span>
                  <span>Away: <strong>{fmtMin(data.breakdown.away)}</strong></span>
                </div>
              </div>
              <div className="text-xs sm:border-l sm:pl-3">
                <p className="font-semibold uppercase tracking-wide text-muted-foreground text-[10px]">
                  Timing (09:00–18:00 IST)
                </p>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                  <span>Office Hrs: <strong>{fmtMin(data.breakdown.officeHours)}</strong></span>
                  <span>Beyond Hrs: <strong>{fmtMin(data.breakdown.beyondHours)}</strong></span>
                </div>
              </div>
            </div>
          )}

          {/* Per-request */}
          <div className="rounded-lg border bg-card">
            <div className="border-b px-3 py-2 text-sm font-semibold">Hours by request (tickets)</div>
            {data.byRequest.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">No request work in this range.</p>
            ) : (
              <>
                <div className="divide-y">
                  {data.byRequest.slice((reqPage - 1) * pageSize, reqPage * pageSize).map((r) => (
                    <a
                      key={r.id}
                      href={apiPath(`/requests/${r.id}`)}
                      className="flex items-center justify-between gap-3 p-3 text-sm no-underline transition-colors hover:bg-muted/40 hover:no-underline"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          REQ-{String(r.number).padStart(4, "0")} — {r.title}
                        </p>
                        <p className="text-xs text-muted-foreground">{r.sessions} session{r.sessions === 1 ? "" : "s"}</p>
                      </div>
                      <span className="shrink-0 font-semibold text-primary">{fmtMin(r.minutes)}</span>
                    </a>
                  ))}
                </div>
                <PaginationBar total={data.byRequest.length} page={reqPage} pageSize={pageSize} onPageChange={setReqPage} />
              </>
            )}
          </div>

          {/* Per-task (Main Task → Sub-task umbrella rollup) */}
          <div className="rounded-lg border bg-card">
            <div className="border-b px-3 py-2 text-sm font-semibold">
              Hours by task (main &amp; sub-task rollup)
            </div>
            {(() => {
              const mainList = data.byMainTask ?? [];
              if (mainList.length === 0 && data.byTask.length === 0) {
                return (
                  <p className="p-4 text-sm text-muted-foreground">
                    No completed task hours in this range.
                  </p>
                );
              }
              if (mainList.length === 0) {
                return (
                  <>
                    <div className="divide-y">
                      {data.byTask.slice((taskPage - 1) * pageSize, taskPage * pageSize).map((t) => (
                        <a
                          key={t.id}
                          href={apiPath(`/tasks/${t.id}`)}
                          className="flex items-center justify-between gap-3 p-3 text-sm no-underline transition-colors hover:bg-muted/40 hover:no-underline"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium">{t.title}</p>
                            <p className="text-xs text-muted-foreground">
                              {t.logs} log{t.logs === 1 ? "" : "s"}
                            </p>
                          </div>
                          <span className="shrink-0 font-semibold text-emerald-700">
                            {fmtMin(t.minutes)}
                          </span>
                        </a>
                      ))}
                    </div>
                    <PaginationBar total={data.byTask.length} page={taskPage} pageSize={pageSize} onPageChange={setTaskPage} />
                  </>
                );
              }
              return (
                <>
                  <div className="divide-y">
                    {mainList.slice((taskPage - 1) * pageSize, taskPage * pageSize).map((m) => (
                      <div key={m.id} className="bg-card">
                        <a
                          href={apiPath(`/tasks/${m.id}`)}
                          className="flex items-center justify-between gap-3 p-3 text-sm no-underline transition-colors hover:bg-muted/40 hover:no-underline"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold">{m.title}</p>
                            <p className="text-xs text-muted-foreground">
                              {m.subTasks.length > 0 ? (
                                <>
                                  {m.directMinutes > 0 ? `Direct: ${fmtMin(m.directMinutes)} · ` : ""}
                                  {m.subTasks.length} sub-task{m.subTasks.length === 1 ? "" : "s"}:{" "}
                                  {fmtMin(m.subTaskMinutes)} ({m.logs} log{m.logs === 1 ? "" : "s"})
                                </>
                              ) : (
                                `${m.logs} log${m.logs === 1 ? "" : "s"}`
                              )}
                            </p>
                          </div>
                          <span className="shrink-0 font-semibold text-emerald-700">
                            {fmtMin(m.totalMinutes)}
                          </span>
                        </a>
                        {m.subTasks.length > 0 && (
                          <div className="divide-y border-t bg-muted/15 pl-6">
                            {m.subTasks.map((st) => (
                              <a
                                key={st.id}
                                href={apiPath(`/tasks/${st.id}`)}
                                className="flex items-center justify-between gap-3 px-3 py-2 text-xs no-underline transition-colors hover:bg-muted/40 hover:no-underline"
                              >
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <span className="text-muted-foreground">↳</span>
                                  <span className="truncate font-medium">{st.title}</span>
                                  <span className="text-muted-foreground">
                                    ({st.logs} log{st.logs === 1 ? "" : "s"})
                                  </span>
                                </div>
                                <span className="shrink-0 font-semibold text-emerald-700">
                                  {fmtMin(st.minutes)}
                                </span>
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                  <PaginationBar total={mainList.length} page={taskPage} pageSize={pageSize} onPageChange={setTaskPage} />
                </>
              );
            })()}
          </div>

          {/* Day-by-day */}
          <div className="rounded-lg border bg-card">
            <div className="border-b px-3 py-2 text-sm font-semibold">Day-by-day</div>
            {data.byDay.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">No active days.</p>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] text-left text-xs">
                    <thead className="bg-muted/40 text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">Date</th>
                        <th className="px-3 py-2 font-medium">Requests</th>
                        <th className="px-3 py-2 font-medium">Tasks</th>
                        <th className="px-3 py-2 font-medium">Total</th>
                        <th className="px-3 py-2 font-medium">Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.byDay.slice((dayPage - 1) * pageSize, dayPage * pageSize).map((d) => (
                        <tr key={d.date} className="border-t">
                          <td className="whitespace-nowrap px-3 py-2 font-medium">{d.date}</td>
                          <td className="px-3 py-2">{d.requestMinutes ? fmtMin(d.requestMinutes) : "—"}</td>
                          <td className="px-3 py-2 text-emerald-700">{d.taskMinutes ? fmtMin(d.taskMinutes) : "—"}</td>
                          <td className="px-3 py-2 font-semibold">{fmtMin(d.totalMinutes)}</td>
                          <td className="max-w-[240px] px-3 py-2 text-muted-foreground">
                            {d.entries
                              .slice(0, 3)
                              .map((e) => e.title)
                              .join(" · ")}
                            {d.entries.length > 3 ? ` +${d.entries.length - 3}` : ""}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationBar total={data.byDay.length} page={dayPage} pageSize={pageSize} onPageChange={setDayPage} />
              </>
            )}
          </div>

          {/* Entries */}
          <div className="rounded-lg border bg-card">
            <div className="border-b px-3 py-2 text-sm font-semibold">Entries ({data.entries.length})</div>
            {data.entries.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">Nothing yet.</p>
            ) : (
              <>
                <div className="divide-y">
                  {data.entries.slice((entryPage - 1) * pageSize, entryPage * pageSize).map((e) => (
                    <a
                      key={e.id}
                      href={apiPath(e.source === "REQUEST" ? `/requests/${e.refId}` : `/tasks/${e.refId}`)}
                      className="flex items-center justify-between gap-3 p-3 text-sm no-underline transition-colors hover:bg-muted/40 hover:no-underline"
                    >
                      <div className="min-w-0 flex flex-wrap items-center gap-1.5">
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
                        <span className="truncate">
                          {e.source === "REQUEST" && e.number
                            ? `REQ-${String(e.number).padStart(4, "0")} — `
                            : e.parentTaskTitle
                              ? `${e.parentTaskTitle} › `
                              : ""}
                          {e.title}
                        </span>
                        <span className="text-xs text-muted-foreground">{e.date}</span>
                      </div>
                      {e.isEvent ? (
                        <span className="shrink-0 text-xs font-medium text-violet-700 dark:text-violet-300">
                          {e.startMin !== null && e.startMin !== undefined
                            ? `${String(Math.floor(e.startMin / 60)).padStart(2, "0")}:${String(e.startMin % 60).padStart(2, "0")}`
                            : "All day"}
                        </span>
                      ) : (
                        <span className="shrink-0 font-semibold">{fmtMin(e.minutes)}</span>
                      )}
                    </a>
                  ))}
                </div>
                <PaginationBar
                  total={data.entries.length}
                  page={entryPage}
                  pageSize={pageSize}
                  onPageChange={setEntryPage}
                  onPageSizeChange={setPageSize}
                />
              </>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}

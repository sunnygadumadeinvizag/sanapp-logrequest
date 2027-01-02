"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiPath } from "sanapp-common-ui";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { PaginationBar } from "./PaginationBar";
import { Loader2, Search } from "lucide-react";

type SummaryRow = {
  taskId: string;
  title: string;
  parentTaskTitle: string | null;
  scheduleText: string;
  recurrence: string;
  specificDate: string | null;
  createdAt: string;
  updatedAt: string;
  latestLoggedAt: string | null;
  active: boolean;
  isEvent?: boolean;
  isTransferredTask?: boolean;
  isDueEligible: boolean;
  daysWorked: number;
  daysMissed: number;
  daysPending: number;
  totalMinutesLabel: string;
  missedDates: string[];
  currentStatus: string;
};

const RECURRING_SET = new Set([
  "DAILY",
  "WEEKLY",
  "MONTHLY",
  "QUARTERLY",
  "HALF_YEARLY",
  "YEARLY",
]);

function lastActivityMs(r: SummaryRow): number {
  const crt = r.createdAt ? new Date(r.createdAt).getTime() : 0;
  const upd = r.updatedAt ? new Date(r.updatedAt).getTime() : 0;
  const log = r.latestLoggedAt ? new Date(r.latestLoggedAt).getTime() : 0;
  return Math.max(crt, upd, log);
}

export function TaskMonitorClient() {
  const [rows, setRows] = useState<SummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterKind, setFilterKind] = useState("ALL");
  const [sortBy, setSortBy] = useState("RECENTLY_ADDED");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const listRes = await fetch(apiPath("/api/tasks"), { cache: "no-store" });
      if (!listRes.ok) throw new Error("tasks");
      const list = await listRes.json();
      const tasks = (list.tasks ?? []) as {
        id: string;
        title: string;
        parentTask?: { id: string; title: string } | null;
        scheduleText: string;
        recurrence: string;
        specificDate?: string | null;
        createdAt?: string;
        updatedAt?: string;
        active: boolean;
        isEvent?: boolean;
        isTransferredTask?: boolean;
        currentLog?: { status: string } | null;
        logs?: { loggedAt?: string | null }[];
      }[];
      const summaries: SummaryRow[] = await Promise.all(
        tasks.map(async (t) => {
          const isDueEligible =
            t.recurrence !== "OPEN" && !(t.recurrence === "ONE_TIME" && !t.specificDate);
          const latestLoggedAt = (t.logs ?? []).reduce<string | null>((best, l) => {
            if (!l.loggedAt) return best;
            if (!best) return l.loggedAt;
            return new Date(l.loggedAt).getTime() > new Date(best).getTime() ? l.loggedAt : best;
          }, null);
          const base = {
            taskId: t.id,
            title: t.title,
            parentTaskTitle: t.parentTask?.title ?? null,
            scheduleText: t.scheduleText,
            recurrence: t.recurrence,
            specificDate: t.specificDate ?? null,
            createdAt: t.createdAt ?? "",
            updatedAt: t.updatedAt ?? "",
            latestLoggedAt,
            active: t.active,
            isEvent: Boolean(t.isEvent),
            isTransferredTask: Boolean(t.isTransferredTask),
            isDueEligible,
            currentStatus: t.currentLog?.status ?? "PENDING",
          };
          const res = await fetch(apiPath(`/api/tasks/${t.id}/stats`), { cache: "no-store" });
          if (!res.ok) {
            return {
              ...base,
              daysWorked: 0,
              daysMissed: 0,
              daysPending: 0,
              totalMinutesLabel: "0m",
              missedDates: [],
            };
          }
          const s = await res.json();
          return {
            ...base,
            daysWorked: s.daysWorked,
            daysMissed: s.daysMissed,
            daysPending: s.daysPending,
            totalMinutesLabel: s.totalMinutesLabel ?? "0m",
            missedDates: s.missedDates ?? [],
          };
        })
      );
      setRows(summaries);
    } catch {
      setErr("Could not load monitor data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (filterKind === "RECURRING_ALL" && !RECURRING_SET.has(r.recurrence)) return false;
      if (filterKind === "DAILY" && r.recurrence !== "DAILY") return false;
      if (filterKind === "WEEKLY" && r.recurrence !== "WEEKLY") return false;
      if (filterKind === "MONTHLY" && r.recurrence !== "MONTHLY") return false;
      if (
        filterKind === "OTHER_RECURRING" &&
        !["QUARTERLY", "HALF_YEARLY", "YEARLY"].includes(r.recurrence)
      )
        return false;
      if (filterKind === "DUE_DATE" && !r.specificDate) return false;
      if (
        filterKind === "OPEN_NO_DUE" &&
        !((r.recurrence === "OPEN" || r.recurrence === "ONE_TIME") && !r.specificDate)
      )
        return false;
      if (filterKind === "EVENTS" && !r.isEvent) return false;
      if (filterKind === "TRANSFERRED" && !r.isTransferredTask) return false;
      if (!q) return true;
      return `${r.title} ${r.parentTaskTitle ?? ""} ${r.scheduleText} ${r.recurrence}`
        .toLowerCase()
        .includes(q);
    });
    const sorted = [...list];
    if (sortBy === "RECENTLY_UPDATED") {
      sorted.sort((a, b) => lastActivityMs(b) - lastActivityMs(a));
    } else if (sortBy === "TITLE_ASC") {
      sorted.sort((a, b) => a.title.localeCompare(b.title));
    } else {
      sorted.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    }
    return sorted;
  }, [rows, searchQuery, filterKind, sortBy]);

  const isFiltering = searchQuery.trim().length > 0 || filterKind !== "ALL";
  const totalWorked = filteredRows.reduce((s, r) => s + r.daysWorked, 0);
  const totalMissed = filteredRows.reduce((s, r) => s + r.daysMissed, 0);

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading your monitor…
      </div>
    );
  }

  if (err) {
    return (
      <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
        {err}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">
            Days worked ({isFiltering ? "filtered" : "all tasks"})
          </p>
          <p className="mt-1 text-2xl font-bold text-primary">{totalWorked}</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">
            Days missed ({isFiltering ? "filtered" : "all tasks"})
          </p>
          <p className="mt-1 text-2xl font-bold text-destructive">{totalMissed}</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground">
            Tasks tracked ({isFiltering ? `${filteredRows.length} of ${rows.length}` : "all"})
          </p>
          <p className="mt-1 text-2xl font-bold">{filteredRows.length}</p>
        </div>
      </div>

      {rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search tasks (title, main task, schedule)…"
              className="h-9 pl-8 text-sm"
            />
          </div>
          <div className="w-full sm:w-64">
            <SearchableSelect
              value={filterKind}
              onValueChange={(v) => {
                setFilterKind(v || "ALL");
                setPage(1);
              }}
              options={[
                { value: "ALL", label: "All tasks" },
                { value: "RECURRING_ALL", label: "All Recurring Tasks" },
                { value: "DAILY", label: "Recurring — Daily" },
                { value: "WEEKLY", label: "Recurring — Weekly" },
                { value: "MONTHLY", label: "Recurring — Monthly" },
                { value: "OTHER_RECURRING", label: "Recurring — Quarterly / Half-yearly / Yearly" },
                { value: "DUE_DATE", label: "All Due Date Tasks" },
                { value: "OPEN_NO_DUE", label: "Open / User Story & No Due Date" },
                { value: "EVENTS", label: "Events (Leave, Entry/Exit)" },
                { value: "TRANSFERRED", label: "Transferred Tasks" },
              ]}
              placeholder="Filter tasks..."
              searchPlaceholder="Search filter..."
              className="h-9 text-sm"
            />
          </div>
          <div className="w-full sm:w-48">
            <SearchableSelect
              value={sortBy}
              onValueChange={(v) => {
                setSortBy(v || "RECENTLY_ADDED");
                setPage(1);
              }}
              options={[
                { value: "RECENTLY_ADDED", label: "Recently Added" },
                { value: "RECENTLY_UPDATED", label: "Recently Updated" },
                { value: "TITLE_ASC", label: "Title (A–Z)" },
              ]}
              placeholder="Sort by..."
              searchPlaceholder="Search sort..."
              className="h-9 text-sm"
            />
          </div>
        </div>
      )}

      {rows.length === 0 ? (
        <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">
          No tasks to monitor yet.{" "}
          <a href={apiPath("/tasks/new")} className="text-primary underline">
            Create one
          </a>
          .
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">
          No tasks match your search or filter.{" "}
          <button
            type="button"
            className="text-primary underline"
            onClick={() => {
              setSearchQuery("");
              setFilterKind("ALL");
              setPage(1);
            }}
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border bg-card">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Task</th>
                  <th className="px-3 py-2 font-medium">Schedule</th>
                  <th className="px-3 py-2 font-medium">Worked</th>
                  <th className="px-3 py-2 font-medium">Missed</th>
                  <th className="px-3 py-2 font-medium">Hours</th>
                  <th className="px-3 py-2 font-medium">Now</th>
                  <th className="px-3 py-2 font-medium" />
                </tr>
              </thead>
              <tbody>
                {filteredRows.slice((page - 1) * pageSize, page * pageSize).map((r) => (
                  <tr key={r.taskId} className="border-t">
                    <td className="px-3 py-2 font-medium">
                      <a href={apiPath(`/tasks/${r.taskId}`)} className="text-primary hover:underline">
                        {r.parentTaskTitle ? `${r.parentTaskTitle} › ` : ""}
                        {r.title}
                      </a>
                    </td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{r.scheduleText}</td>
                    <td className="px-3 py-2">{r.daysWorked}</td>
                    <td className={`px-3 py-2 ${r.daysMissed ? "font-medium text-destructive" : ""}`}>
                      {r.daysMissed}
                    </td>
                    <td className="px-3 py-2">{r.totalMinutesLabel}</td>
                    <td className="px-3 py-2">
                      {!r.isDueEligible ? (
                        <Badge variant={r.active ? "default" : "secondary"}>
                          {r.active ? "Open" : "Closed"}
                        </Badge>
                      ) : (
                        <Badge
                          variant={
                            r.currentStatus === "COMPLETED"
                              ? "default"
                              : r.currentStatus === "MISSED"
                                ? "destructive"
                                : r.currentStatus === "SKIPPED"
                                  ? "secondary"
                                  : "outline"
                          }
                        >
                          {r.currentStatus}
                        </Badge>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs">
                      <a href={apiPath(`/tasks/${r.taskId}/calendar`)} className="text-primary hover:underline">
                        Calendar
                      </a>
                      <span className="mx-1 text-muted-foreground">·</span>
                      <a href={apiPath(`/tasks/${r.taskId}`)} className="text-primary hover:underline">
                        Detail
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar
            total={filteredRows.length}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            pageSizeOptions={[10, 15, 25, 50]}
          />
        </div>
      )}
    </div>
  );
}

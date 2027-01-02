"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiPath } from "sanapp-common-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DatePicker } from "./DatePicker";
import { PaginationBar } from "./PaginationBar";
import { QuickLogEffortDialog } from "./QuickLogEffortDialog";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Loader2,
  Pencil,
  Trash2,
  CheckCircle2,
  Clock,
  SkipForward,
  ChevronDown,
  ChevronRight,
  History,
  Search,
  Users,
} from "lucide-react";

type Participant = { id: string; username: string; name: string };

type TaskLog = {
  id: string;
  userId: string;
  user?: Participant;
  periodKey: string;
  status: string;
  minutes: number;
  note: string | null;
  logDate: string | null;
  loggedAt: string | null;
};

type Task = {
  id: string;
  title: string;
  description: string | null;
  recurrence: string;
  weekday: number | null;
  dayOfMonth: number | null;
  monthOfYear: number | null;
  anchorMonth: number | null;
  specificDate: string | null;
  scheduleText: string;
  reminderEnabled: boolean;
  reminderTime?: string | null;
  excludeFromWorkHours?: boolean;
  isEvent?: boolean;
  createdByUserId?: string | null;
  createdByUser?: Participant | null;
  isTransferredTask?: boolean;
  active: boolean;
  parentTaskId?: string | null;
  parentTask?: { id: string; title: string } | null;
  createdAt: string;
  updatedAt?: string;
  user?: Participant;
  assignees: Participant[];
  viewers?: Participant[];
  requesters?: Participant[];
  participants: Participant[];
  isCreator: boolean;
  canLog?: boolean;
  logOnBehalfOf?: Participant | null;
  currentPeriod: string;
  currentLog: TaskLog | null;
  logs: TaskLog[];
};

const REC_LABELS: Record<string, string> = {
  OPEN: "No definite time / No due date",
  DAILY: "Daily",
  WEEKLY: "Weekly",
  MONTHLY: "Monthly",
  QUARTERLY: "Quarterly",
  HALF_YEARLY: "Half-yearly",
  YEARLY: "Yearly",
  ONE_TIME: "One-time",
};
const STATUS_BADGE: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  PENDING: "outline",
  COMPLETED: "default",
  MISSED: "destructive",
  SKIPPED: "secondary",
};
const STATUS_LABEL: Record<string, string> = {
  PENDING: "Pending",
  COMPLETED: "Completed",
  MISSED: "Missed",
  SKIPPED: "Skipped",
};

function fmtMinutes(m: number) {
  if (!m) return "0 min";
  const h = Math.floor(m / 60);
  const min = m % 60;
  if (h && min) return `${h} h ${min} min`;
  if (h) return `${h} h`;
  return `${min} min`;
}

function periodLabel(key: string) {
  const base = key.split("#")[0];
  if (/^\d{4}-\d{2}$/.test(base)) {
    const [y, m] = base.split("-");
    const d = new Date(Number(y), Number(m) - 1, 1);
    return d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  }
  const d = new Date(`${base}T00:00:00Z`);
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

function todayIST(): string {
  // YYYY-MM-DD of "now" in IST for the date input default.
  const ist = new Date(Date.now() + (5.5 * 60 * 60 * 1000));
  return ist.toISOString().slice(0, 10);
}

export function TasksClient({
  initialTasks,
  meId,
  users = [],
}: {
  initialTasks: Task[];
  meId: string;
  users?: { id: string; username: string; name: string; role: string }[];
}) {
  const router = useRouter();
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Task | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterKind, setFilterKind] = useState("ALL");
  const [sortBy, setSortBy] = useState("RECENTLY_ADDED");

  // Unified Log Effort dialog state
  const [effortModalTask, setEffortModalTask] = useState<Task | null>(null);

  // Comment-only log dialog state
  const [logTarget, setLogTarget] = useState<Task | null>(null);
  const [logMinutes, setLogMinutes] = useState("30");
  const [logNote, setLogNote] = useState("");
  const [logDate, setLogDate] = useState(todayIST());
  const [logFile, setLogFile] = useState<File | null>(null);
  const [logCommentOnly, setLogCommentOnly] = useState(false);

  // Edit dialog state
  const [editTarget, setEditTarget] = useState<Task | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editRecurrence, setEditRecurrence] = useState("DAILY");
  const [editWeekday, setEditWeekday] = useState("1");
  const [editDayOfMonth, setEditDayOfMonth] = useState("1");
  const [editMonthOfYear, setEditMonthOfYear] = useState("1");
  const [editAnchorMonth, setEditAnchorMonth] = useState("1");
  const [editSpecificDate, setEditSpecificDate] = useState("");
  const [editReminder, setEditReminder] = useState(true);
  const [editReminderTime, setEditReminderTime] = useState("09:00");
  const [editExcludeFromWorkHours, setEditExcludeFromWorkHours] = useState(false);
  const [editIsEvent, setEditIsEvent] = useState(false);
  const [editParentTaskId, setEditParentTaskId] = useState("");
  const [editAssignees, setEditAssignees] = useState<string[]>([]);
  const [editViewers, setEditViewers] = useState<string[]>([]);
  const [editRequesters, setEditRequesters] = useState<string[]>([]);

  const flash = (ok: boolean, text: string) => {
    setMsg(ok ? text : null);
    setErr(ok ? null : text);
    setTimeout(() => {
      setMsg(null);
      setErr(null);
    }, 4000);
  };

  function applyLog(taskId: string, log: TaskLog) {
    setTasks((ts) =>
      ts.map((t) => {
        if (t.id !== taskId) return t;
        const others = t.logs.filter(
          (l) => !(l.periodKey === log.periodKey && l.userId === log.userId)
        );
        const nextLogs = [log, ...others];
        const currentLog =
          log.periodKey === t.currentPeriod && log.userId === meId ? log : t.currentLog;
        return { ...t, logs: nextLogs, currentLog };
      })
    );
  }

  async function postLog(
    task: Task,
    status: string,
    minutes = 0,
    note = "",
    date?: string,
    file?: File | null,
    commentOnly = false
  ) {
    setBusyId(task.id);
    try {
      let res: Response;
      if (!commentOnly && status === "COMPLETED" && file) {
        const fd = new FormData();
        fd.set("status", status);
        fd.set("minutes", String(minutes));
        fd.set("note", note);
        if (date) fd.set("date", date);
        fd.set("file", file);
        res = await fetch(apiPath(`/api/tasks/${task.id}/log`), { method: "POST", body: fd });
      } else {
        res = await fetch(apiPath(`/api/tasks/${task.id}/log`), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(
            commentOnly
              ? { action: "COMMENT", commentOnly: true, note, date: date || undefined }
              : { status, minutes, note, date: date || undefined }
          ),
        });
      }
      const d = await res.json();
      if (!res.ok) {
        flash(
          false,
          d?.error === "pdf_required"
            ? "PDF required to close this day (max 1 MB)."
            : d?.error === "note_required"
              ? "Please enter a comment."
              : (d?.error ?? "Could not save log")
        );
        return false;
      }
      applyLog(task.id, d.log);
      flash(
        true,
        commentOnly
          ? `Comment saved for ${date || todayIST()} (no hours logged)`
          : status === "COMPLETED"
            ? `Logged for ${d.log.periodKey}${date && date !== todayIST() ? " (past date)" : ""}`
            : "Updated"
      );
      router.refresh();
      return true;
    } finally {
      setBusyId(null);
    }
  }

  async function removeTask(task: Task, hard: boolean) {
    setBusyId(task.id);
    try {
      await fetch(apiPath(`/api/tasks/${task.id}${hard ? "?hard=1" : ""}`), { method: "DELETE" });
      if (hard) setTasks((ts) => ts.filter((t) => t.id !== task.id));
      else setTasks((ts) => ts.map((t) => (t.id === task.id ? { ...t, active: false } : t)));
      flash(true, hard ? "Task deleted" : "Task paused");
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function toggleActive(task: Task) {
    setBusyId(task.id);
    try {
      await fetch(apiPath(`/api/tasks/${task.id}`), {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ active: !task.active }),
      });
      setTasks((ts) => ts.map((t) => (t.id === task.id ? { ...t, active: !t.active } : t)));
      flash(true, task.active ? "Task paused" : "Task resumed");
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function saveEdit() {
    if (!editTarget || !editTitle.trim()) return;
    setBusyId(editTarget.id);
    try {
      const res = await fetch(apiPath(`/api/tasks/${editTarget.id}`), {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: editTitle.trim(),
          description: editDesc,
          recurrence: editRecurrence,
          weekday: Number(editWeekday),
          dayOfMonth: Number(editDayOfMonth),
          monthOfYear: Number(editMonthOfYear),
          anchorMonth: Number(editAnchorMonth),
          specificDate: editSpecificDate || "",
          reminderEnabled: editReminder,
          reminderTime: editReminder ? editReminderTime : null,
          excludeFromWorkHours: editIsEvent || editExcludeFromWorkHours,
          isEvent: editIsEvent,
          parentTaskId: editParentTaskId || null,
          assigneeIds: editAssignees,
          viewerIds: editViewers,
          requesterIds: editRequesters,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        flash(false, d?.error ?? "Save failed");
        return;
      }
      setEditTarget(null);
      flash(true, "Task updated");
      router.refresh();
      // Re-pull the list so assignee/log changes are reflected.
      const list = await fetch(apiPath("/api/tasks"), { cache: "no-store" });
      if (list.ok) {
        const data = await list.json();
        if (Array.isArray(data.tasks)) setTasks(data.tasks);
      }
    } finally {
      setBusyId(null);
    }
  }

  function openLog(t: Task, commentOnly = false) {
    setLogTarget(t);
    setLogMinutes(String(t.currentLog?.minutes || 30));
    setLogNote(commentOnly ? "" : (t.currentLog?.note ?? ""));
    setLogDate(todayIST());
    setLogFile(null);
    setLogCommentOnly(commentOnly);
  }

  function openEdit(t: Task) {
    setEditTarget(t);
    setEditTitle(t.title);
    setEditDesc(t.description ?? "");
    setEditRecurrence(t.recurrence);
    setEditWeekday(String(t.weekday ?? 1));
    setEditDayOfMonth(String(t.dayOfMonth ?? 1));
    setEditMonthOfYear(String(t.monthOfYear ?? new Date().getMonth() + 1));
    setEditAnchorMonth(String(t.anchorMonth ?? new Date().getMonth() + 1));
    setEditSpecificDate(
      t.specificDate ? t.specificDate.slice(0, 10) : ""
    );
    setEditReminder(t.reminderEnabled);
    setEditReminderTime(t.reminderTime ?? "09:00");
    setEditExcludeFromWorkHours(Boolean(t.excludeFromWorkHours));
    setEditIsEvent(Boolean(t.isEvent));
    setEditParentTaskId(t.parentTaskId ?? "");
    setEditAssignees(t.assignees.map((a) => a.id));
    setEditViewers((t.viewers ?? []).map((v) => v.id));
    setEditRequesters((t.requesters ?? []).map((r) => r.id));
  }

  const totalThisPeriod = tasks.reduce((s, t) => s + (t.currentLog?.minutes ?? 0), 0);
  const canEditSchedule = (t: Task) => t.isCreator;

  const lastActivityMs = (t: Task): number => {
    const upd = t.updatedAt ? new Date(t.updatedAt).getTime() : 0;
    const crt = t.createdAt ? new Date(t.createdAt).getTime() : 0;
    let latestLog = 0;
    for (const l of t.logs) {
      const ts = l.loggedAt ? new Date(l.loggedAt).getTime() : 0;
      if (ts > latestLog) latestLog = ts;
    }
    return Math.max(upd, crt, latestLog);
  };

  const sortTasks = (list: Task[]): Task[] => {
    const copy = [...list];
    if (sortBy === "RECENTLY_UPDATED") {
      copy.sort((a, b) => lastActivityMs(b) - lastActivityMs(a));
    } else if (sortBy === "TITLE_ASC") {
      copy.sort((a, b) => a.title.localeCompare(b.title));
    } else {
      copy.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    }
    return copy;
  };

  const matchesFilterAndSearch = (t: Task): boolean => {
    const RECURRING = ["DAILY", "WEEKLY", "MONTHLY", "QUARTERLY", "HALF_YEARLY", "YEARLY"];
    if (filterKind === "RECURRING_ALL" && !RECURRING.includes(t.recurrence)) return false;
    if (filterKind === "DAILY" && t.recurrence !== "DAILY") return false;
    if (filterKind === "WEEKLY" && t.recurrence !== "WEEKLY") return false;
    if (filterKind === "MONTHLY" && t.recurrence !== "MONTHLY") return false;
    if (
      filterKind === "OTHER_RECURRING" &&
      !["QUARTERLY", "HALF_YEARLY", "YEARLY"].includes(t.recurrence)
    )
      return false;
    if (filterKind === "DUE_DATE" && !t.specificDate) return false;
    if (
      filterKind === "OPEN_NO_DUE" &&
      !((t.recurrence === "OPEN" || t.recurrence === "ONE_TIME") && !t.specificDate)
    )
      return false;
    if (filterKind === "EVENTS" && !t.isEvent) return false;
    if (filterKind === "TRANSFERRED" && !t.isTransferredTask) return false;

    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const hay = [
      t.title,
      t.parentTask?.title ?? "",
      t.description ?? "",
      t.scheduleText,
      t.recurrence,
      ...t.participants.map((p) => `${p.name} ${p.username}`),
    ]
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  };

  const isFiltering = searchQuery.trim().length > 0 || filterKind !== "ALL";

  // Group strict 2-level hierarchy: Main Task → Sub-tasks
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const subTasksByParent = new Map<string, Task[]>();
  const topLevelTasks: Task[] = [];
  for (const t of tasks) {
    if (t.parentTaskId && taskById.has(t.parentTaskId)) {
      const arr = subTasksByParent.get(t.parentTaskId) ?? [];
      arr.push(t);
      subTasksByParent.set(t.parentTaskId, arr);
    } else {
      topLevelTasks.push(t);
    }
  }
  const displayedTasks = isFiltering
    ? sortTasks(tasks.filter(matchesFilterAndSearch))
    : sortTasks(topLevelTasks);
  const eligibleEditParents = tasks.filter(
    (t) => !t.parentTaskId && t.id !== editTarget?.id
  );
  const editTargetHasSubTasks = editTarget
    ? (subTasksByParent.get(editTarget.id)?.length ?? 0) > 0
    : false;

  const taskMinutesSum = (t: Task) =>
    t.logs.filter((l) => l.status === "COMPLETED").reduce((s, l) => s + l.minutes, 0);

  const renderTaskCard = (t: Task, isNested = false) => {
    const isOpenTask = t.recurrence === "OPEN" || t.recurrence === "ONE_TIME";
    const status = t.currentLog?.status ?? "PENDING";
    const expanded = expandedId === t.id;
    const openEffortLogs = isOpenTask ? t.logs.filter((l) => l.status === "COMPLETED") : [];
    const directTotalMinutes = taskMinutesSum(t);
    const childSubs = !isNested ? subTasksByParent.get(t.id) ?? [] : [];
    const subTasksTotalMinutes = childSubs.reduce((s, st) => s + taskMinutesSum(st), 0);
    const umbrellaTotalMinutes = directTotalMinutes + subTasksTotalMinutes;
    const currentPeriodLogs = t.logs.filter((l) => l.periodKey === t.currentPeriod);
    const isOrphanSub = Boolean(t.parentTaskId && t.parentTask && !isNested);

    return (
      <div
        key={t.id}
        className={`rounded-lg border ${
          isNested ? "bg-muted/20 p-3" : "bg-card p-4"
        } ${t.active ? "" : "opacity-70"}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              {isNested && (
                <span className="text-xs font-medium text-muted-foreground">↳</span>
              )}
              {isOrphanSub && t.parentTask && (
                <Badge variant="outline" className="text-[10px] font-medium">
                  {t.parentTask.title} ›
                </Badge>
              )}
              <p className={isNested ? "text-sm font-semibold" : "font-semibold"}>{t.title}</p>
              <Badge variant="outline">{REC_LABELS[t.recurrence] ?? t.recurrence}</Badge>
              {t.logOnBehalfOf && (
                <Badge
                  variant="secondary"
                  className="border-amber-200 bg-amber-50 text-amber-800 text-[10px] dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                >
                  Viewing · {t.logOnBehalfOf.name}
                </Badge>
              )}
              {childSubs.length > 0 && (
                <Badge variant="secondary" className="text-[10px]">
                  {childSubs.length} sub-task{childSubs.length === 1 ? "" : "s"}
                </Badge>
              )}
              {t.isEvent && (
                <Badge variant="secondary" className="border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-200">
                  Event
                </Badge>
              )}
              {t.isTransferredTask && (
                <Badge variant="secondary" className="border-blue-200 bg-blue-50 text-blue-800 text-[10px] dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200">
                  Transferred{t.createdByUser ? ` · ${t.createdByUser.name}` : ""}
                </Badge>
              )}
              {t.excludeFromWorkHours && !t.isEvent && (
                <Badge variant="secondary" className="border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                  Non-work / Break
                </Badge>
              )}
              {isOpenTask ? (
                <>
                  <Badge variant={t.active ? "default" : "secondary"}>
                    {t.active ? "Open" : "Closed"}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    {childSubs.length > 0 ? (
                      <>
                        Umbrella: <strong className="text-foreground">{fmtMinutes(umbrellaTotalMinutes)}</strong>
                        {" · "}direct {fmtMinutes(directTotalMinutes)}
                      </>
                    ) : (
                      <>
                        Total effort: {fmtMinutes(directTotalMinutes)} · {openEffortLogs.length}{" "}
                        {openEffortLogs.length === 1 ? "entry" : "entries"}
                      </>
                    )}
                  </span>
                </>
              ) : (
                <>
                  <Badge variant={STATUS_BADGE[status] ?? "outline"}>
                    {STATUS_LABEL[status] ?? status}
                  </Badge>
                  {!t.active && <Badge variant="secondary">Paused</Badge>}
                  {childSubs.length > 0 && (
                    <span className="text-xs text-muted-foreground">
                      Umbrella: <strong className="text-foreground">{fmtMinutes(umbrellaTotalMinutes)}</strong>
                    </span>
                  )}
                  {t.currentLog?.minutes ? (
                    <span className="text-xs text-muted-foreground">
                      you: {t.currentLog.minutes} min
                    </span>
                  ) : null}
                </>
              )}
              <a
                href={apiPath(`/tasks/${t.id}`)}
                className="text-xs font-medium text-primary hover:underline"
              >
                Detail
              </a>
              <a
                href={apiPath(`/tasks/${t.id}/calendar`)}
                className="text-xs font-medium text-primary hover:underline"
              >
                Calendar
              </a>
              <a
                href={apiPath("/tasks/monitor")}
                className="text-xs font-medium text-primary hover:underline"
              >
                Monitor
              </a>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t.scheduleText}
              {t.currentPeriod ? ` · period ${t.currentPeriod}` : ""}
              {t.reminderEnabled
                ? ` · reminder at ${t.reminderTime ?? "09:00"} IST`
                : " · reminders off"}
            </p>
            {t.description && (
              <p className="mt-1 text-sm text-muted-foreground">{t.description}</p>
            )}

            {(t.participants?.length ?? 0) > 1 && (
              <p className="mt-1.5 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                <Users className="h-3 w-3" />
                {t.participants.map((p, i) => (
                  <span key={p.id}>
                    {i > 0 && ", "}
                    <span className={p.id === meId ? "font-medium text-foreground" : ""}>
                      {p.id === meId ? "You" : p.name}
                    </span>
                  </span>
                ))}
              </p>
            )}

            {currentPeriodLogs.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {currentPeriodLogs.map((l) => (
                  <span
                    key={l.id}
                    className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs"
                    title={l.note ?? undefined}
                  >
                    <span className="font-medium">
                      {l.userId === meId ? "You" : l.user?.name ?? "—"}
                    </span>
                    <Badge variant={STATUS_BADGE[l.status] ?? "outline"} className="px-1 py-0 text-[10px]">
                      {STATUS_LABEL[l.status] ?? l.status}
                    </Badge>
                    {l.status === "COMPLETED" && l.minutes > 0 && (
                      <span className="text-muted-foreground">{l.minutes}m</span>
                    )}
                  </span>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => setExpandedId(expanded ? null : t.id)}
              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              aria-expanded={expanded}
            >
              {expanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              <History className="h-3.5 w-3.5" />
              History ({t.logs.length})
            </button>

            {expanded && (
              <div className="mt-2 overflow-x-auto rounded-md border bg-card">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead className="bg-muted/40 text-muted-foreground">
                    <tr>
                      <th className="px-2 py-1.5 font-medium">Period</th>
                      <th className="px-2 py-1.5 font-medium">Who</th>
                      <th className="px-2 py-1.5 font-medium">Status</th>
                      <th className="px-2 py-1.5 font-medium">Time</th>
                      <th className="px-2 py-1.5 font-medium">Logged</th>
                      <th className="px-2 py-1.5 font-medium">Comment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {t.logs.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-2 py-2 text-muted-foreground">
                          No history yet.
                        </td>
                      </tr>
                    )}
                    {t.logs.map((l) => (
                      <tr key={l.id} className="border-t">
                        <td className="whitespace-nowrap px-2 py-1.5">{periodLabel(l.periodKey)}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">
                          {l.userId === meId ? "You" : l.user?.name ?? "—"}
                        </td>
                        <td className="px-2 py-1.5">
                          <Badge variant={STATUS_BADGE[l.status] ?? "outline"}>
                            {STATUS_LABEL[l.status] ?? l.status}
                          </Badge>
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5">
                          {l.status === "COMPLETED" ? fmtMinutes(l.minutes) : "—"}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-muted-foreground">
                          {l.loggedAt
                            ? new Date(l.loggedAt).toLocaleString("en-IN", {
                                day: "2-digit",
                                month: "short",
                                hour: "2-digit",
                                minute: "2-digit",
                                timeZone: "Asia/Kolkata",
                              })
                            : "—"}
                        </td>
                        <td className="max-w-[220px] px-2 py-1.5 text-muted-foreground">
                          {l.note ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto sm:shrink-0 sm:justify-end">
            {!t.parentTaskId && !isNested && (
              <a
                href={apiPath(`/tasks/new?parentId=${t.id}`)}
                className="inline-flex h-8 items-center rounded-md border bg-background px-2.5 text-xs font-medium text-primary transition-colors hover:bg-muted/50"
                title="Add a sub-task under this main task"
              >
                + Sub-task
              </a>
            )}
            {t.active && t.canLog !== false && isOpenTask && (
              <>
                <Button
                  size="sm"
                  onClick={() => setEffortModalTask(t)}
                  disabled={busyId === t.id}
                  title={
                    t.logOnBehalfOf
                      ? `Log effort on behalf of ${t.logOnBehalfOf.name}`
                      : undefined
                  }
                >
                  <Clock className="mr-1 h-3 w-3" /> Log Effort
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openLog(t, true)}
                  disabled={busyId === t.id}
                  title="Post a status comment for this day without logging hours"
                >
                  Comment
                </Button>
                {t.isCreator && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => toggleActive(t)}
                    disabled={busyId === t.id}
                    title="Close this user story / open task"
                  >
                    <CheckCircle2 className="mr-1 h-3 w-3" /> Close task
                  </Button>
                )}
              </>
            )}
            {t.active && t.canLog !== false && !isOpenTask && (
              <>
                <Button
                  size="sm"
                  onClick={() => setEffortModalTask(t)}
                  disabled={busyId === t.id}
                  title={
                    t.logOnBehalfOf
                      ? `Log effort on behalf of ${t.logOnBehalfOf.name}`
                      : undefined
                  }
                >
                  <Clock className="mr-1 h-3 w-3" /> Log Effort
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openLog(t, true)}
                  disabled={busyId === t.id}
                  title="Post a status comment for this day without logging hours"
                >
                  Comment
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setEffortModalTask(t)}
                  disabled={busyId === t.id}
                  title="Log effort and mark this period done"
                >
                  <CheckCircle2 className="mr-1 h-3 w-3" /> Done
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => postLog(t, "SKIPPED")}
                  disabled={busyId === t.id}
                  title="Skip this period"
                >
                  <SkipForward className="mr-1 h-3 w-3" /> Skip
                </Button>
              </>
            )}
            {t.active && t.canLog !== false && !isOpenTask && (status === "COMPLETED" || status === "SKIPPED") && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => postLog(t, "PENDING")}
                disabled={busyId === t.id}
                title="Reopen this period for you"
              >
                Reopen
              </Button>
            )}
            {!t.active && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => toggleActive(t)}
                disabled={busyId === t.id}
                title={isOpenTask ? "Reopen this task" : "Resume this task"}
              >
                {isOpenTask ? "Reopen task" : "Resume"}
              </Button>
            )}
            {canEditSchedule(t) && (
              <Button variant="ghost" size="sm" onClick={() => openEdit(t)} title="Edit task">
                <Pencil className="h-3.5 w-3.5" />
              </Button>
            )}
            {t.isCreator && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRemoveTarget(t)}
                title={t.active ? "Pause task" : "Delete task"}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>

        {!isFiltering && childSubs.length > 0 && (
          <div className="mt-3 space-y-2 border-l-2 border-primary/25 pl-3">
            {sortTasks(childSubs).map((st) => renderTaskCard(st, true))}
          </div>
        )}
      </div>
    );
  };

  const showDay = ["MONTHLY", "QUARTERLY", "HALF_YEARLY", "YEARLY"].includes(editRecurrence);
  const MONTHS = [
    "", "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  return (
    <div className="space-y-4">
      {(msg || err) && (
        <div
          className={`rounded-md border px-3 py-2 text-sm ${
            err ? "border-red-300 bg-red-50 text-red-700" : "border-green-300 bg-green-50 text-green-700"
          }`}
        >
          {err ?? msg}
        </div>
      )}

      {tasks.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search all tasks (title, main task, person, schedule)…"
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

      {tasks.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <p>
            Time you logged this period across all tasks:{" "}
            <span className="font-semibold text-foreground">{fmtMinutes(totalThisPeriod)}</span>
          </p>
          {isFiltering && (
            <p className="text-xs">
              Showing <strong className="text-foreground">{displayedTasks.length}</strong> of{" "}
              <strong className="text-foreground">{tasks.length}</strong> tasks
            </p>
          )}
        </div>
      )}

      {tasks.length === 0 ? (
        <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">
          No tasks yet. Create a daily, weekly, monthly, quarterly, half-yearly, yearly or one-time task.
        </div>
      ) : displayedTasks.length === 0 ? (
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
        <div className="space-y-3">
          {displayedTasks.slice((page - 1) * pageSize, page * pageSize).map((t) =>
            renderTaskCard(t, false)
          )}
          <div className="rounded-lg border bg-card">
            <PaginationBar
              total={displayedTasks.length}
              page={page}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              pageSizeOptions={[10, 25, 50]}
            />
          </div>
        </div>
      )}

      {/* Log time dialog — supports past dates (backfill with a comment). */}
      <Dialog open={logTarget !== null} onOpenChange={(o) => !o && setLogTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {logCommentOnly
                ? "Add comment"
                : logTarget && (logTarget.recurrence === "OPEN" || logTarget.recurrence === "ONE_TIME")
                  ? "Add effort / work log"
                  : "Log time"}{" "}
              — {logTarget?.title}
            </DialogTitle>
            <DialogDescription>
              {logCommentOnly
                ? "Post a comment/status update for this day without logging any hours."
                : "Record minutes and a comment. Attachment is optional (max 1 MB). Sunday and past dates are allowed."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <label className="flex cursor-pointer items-center gap-2 rounded-md border bg-muted/20 px-3 py-2 text-sm font-medium">
              <Checkbox
                checked={logCommentOnly}
                onCheckedChange={(v) => setLogCommentOnly(v === true)}
              />
              <span>Comment only for this day (do not log hours)</span>
            </label>
            <div className="space-y-2">
              <Label htmlFor="log-date">Date</Label>
              <DatePicker
                id="log-date"
                max={todayIST()}
                value={logDate}
                onChange={setLogDate}
                className="h-9 w-full"
              />
              <p className="text-xs text-muted-foreground">
                {logDate === todayIST()
                  ? `Today — maps to period ${logTarget?.currentPeriod ?? ""}`
                  : `Past date — the comment explains what was done then.`}
              </p>
            </div>
            {!logCommentOnly && (
              <div className="space-y-2">
                <Label htmlFor="log-minutes">Minutes</Label>
                <Input
                  id="log-minutes"
                  type="number"
                  min={0}
                  max={1440}
                  value={logMinutes}
                  onChange={(e) => setLogMinutes(e.target.value)}
                />
                <div className="flex flex-wrap gap-1.5">
                  {[15, 30, 60, 120].map((m) => (
                    <Button
                      key={m}
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setLogMinutes(String(m))}
                    >
                      {m} min
                    </Button>
                  ))}
                </div>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="log-note">
                Comment {logCommentOnly ? "(required — no hours will be logged)" : logDate !== todayIST() ? "(required for past dates)" : "(optional)"}
              </Label>
              <Textarea
                id="log-note"
                rows={2}
                value={logNote}
                onChange={(e) => setLogNote(e.target.value)}
                placeholder={logCommentOnly ? "e.g. Someone else is working on this / waiting for update" : "What did you do?"}
              />
            </div>
            {!logCommentOnly && (
              <div className="space-y-2 rounded-lg border border-dashed p-3">
                <Label htmlFor="log-pdf">Attachment (optional PDF — max 1 MB)</Label>
                <Input
                  id="log-pdf"
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    if (f && f.size > 1024 * 1024) {
                      flash(false, "PDF must be 1 MB or smaller.");
                      e.target.value = "";
                      setLogFile(null);
                      return;
                    }
                    if (f && f.type && f.type !== "application/pdf") {
                      flash(false, "Only PDF files are allowed.");
                      e.target.value = "";
                      setLogFile(null);
                      return;
                    }
                    setLogFile(f);
                  }}
                />
                {logFile && (
                  <p className="text-xs text-muted-foreground">
                    {logFile.name} · {Math.round(logFile.size / 1024)} KB
                  </p>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLogTarget(null)} disabled={busyId === logTarget?.id}>
              Cancel
            </Button>
            <Button
              onClick={async () => {
                if (!logTarget) return;
                if (logCommentOnly && !logNote.trim()) {
                  flash(false, "Enter a comment for this day.");
                  return;
                }
                if (!logCommentOnly && logDate !== todayIST() && !logNote.trim()) {
                  flash(false, "Add a comment explaining the past-date entry.");
                  return;
                }
                const ok = await postLog(
                  logTarget,
                  "COMPLETED",
                  logCommentOnly ? 0 : (Number(logMinutes) || 0),
                  logNote,
                  logDate,
                  logCommentOnly ? null : logFile,
                  logCommentOnly
                );
                if (ok) {
                  setLogTarget(null);
                  setLogFile(null);
                }
              }}
              disabled={busyId === logTarget?.id}
            >
              {busyId === logTarget?.id ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
              {logCommentOnly
                ? "Save comment"
                : logTarget && (logTarget.recurrence === "OPEN" || logTarget.recurrence === "ONE_TIME")
                  ? "Add effort"
                  : "Save & close day"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit dialog */}
      <Dialog open={editTarget !== null} onOpenChange={(o) => !o && setEditTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit task</DialogTitle>
            <DialogDescription>Update the title, schedule, assignees and reminder.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="edit-title">Title</Label>
              <Input id="edit-title" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Main task (optional — 2 levels max)</Label>
              <SearchableSelect
                value={editParentTaskId}
                onValueChange={setEditParentTaskId}
                disabled={editTargetHasSubTasks}
                options={[
                  { value: "", label: "None (Main task)" },
                  ...eligibleEditParents.map((pt) => ({ value: pt.id, label: pt.title })),
                ]}
                placeholder="None (Main task)"
                searchPlaceholder="Search main tasks..."
              />
              {editTargetHasSubTasks && (
                <p className="text-xs text-muted-foreground">
                  This main task already has sub-tasks and cannot be nested under another task.
                </p>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Repeats</Label>
                <SearchableSelect
                  value={editRecurrence}
                  onValueChange={setEditRecurrence}
                  options={Object.entries(REC_LABELS).map(([v, l]) => ({ value: v, label: l }))}
                  placeholder="Select schedule..."
                  searchPlaceholder="Search schedule..."
                />
              </div>
              {editRecurrence === "WEEKLY" && (
                <div className="space-y-2">
                  <Label>Day of week</Label>
                  <SearchableSelect
                    value={editWeekday}
                    onValueChange={setEditWeekday}
                    options={DAY_NAMES.map((d, i) => ({ value: String(i), label: d }))}
                    placeholder="Select day..."
                    searchPlaceholder="Search day..."
                  />
                </div>
              )}
              {(editRecurrence === "ONE_TIME" || editRecurrence === "OPEN") && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="edit-specific">Due date (optional)</Label>
                    {editSpecificDate && (
                      <button
                        type="button"
                        className="text-xs text-primary hover:underline"
                        onClick={() => setEditSpecificDate("")}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <DatePicker
                    id="edit-specific"
                    value={editSpecificDate}
                    onChange={setEditSpecificDate}
                    placeholder="No due date (optional)"
                    className="h-9 w-full"
                  />
                </div>
              )}
              {showDay && (
                <div className="space-y-2">
                  <Label htmlFor="edit-dom">Day of month (1–31)</Label>
                  <Input
                    id="edit-dom"
                    type="number"
                    min={1}
                    max={31}
                    value={editDayOfMonth}
                    onChange={(e) => setEditDayOfMonth(e.target.value)}
                  />
                </div>
              )}
              {editRecurrence === "YEARLY" && (
                <div className="space-y-2">
                  <Label>Month</Label>
                  <SearchableSelect
                    value={editMonthOfYear}
                    onValueChange={setEditMonthOfYear}
                    options={MONTHS.slice(1).map((m, i) => ({ value: String(i + 1), label: m }))}
                    placeholder="Select month..."
                    searchPlaceholder="Search month..."
                  />
                </div>
              )}
              {(editRecurrence === "QUARTERLY" || editRecurrence === "HALF_YEARLY") && (
                <div className="space-y-2">
                  <Label>Cycle starts in</Label>
                  <SearchableSelect
                    value={editAnchorMonth}
                    onValueChange={setEditAnchorMonth}
                    options={MONTHS.slice(1).map((m, i) => ({ value: String(i + 1), label: m }))}
                    placeholder="Select month..."
                    searchPlaceholder="Search month..."
                  />
                </div>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-desc">Description</Label>
              <Textarea
                id="edit-desc"
                rows={3}
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
              />
            </div>
            <div className="rounded-lg border p-3">
              <Label className="text-sm font-medium">Assign to</Label>
              <p className="mb-2 text-xs text-muted-foreground">
                Assigned people can each log time and comments for this task.
              </p>
              {users.filter((u) => u.id !== meId).length === 0 ? (
                <p className="text-sm text-muted-foreground">No other users yet.</p>
              ) : (
                <div className="max-h-40 space-y-1.5 overflow-y-auto">
                  {users
                    .filter((u) => u.id !== meId)
                    .map((u) => (
                      <label
                        key={u.id}
                        className="flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 text-sm hover:bg-muted/40"
                      >
                        <Checkbox
                          checked={editAssignees.includes(u.id)}
                          onCheckedChange={() =>
                            setEditAssignees((ids) =>
                              ids.includes(u.id) ? ids.filter((x) => x !== u.id) : [...ids, u.id]
                            )
                          }
                        />
                        <span className="min-w-0 flex-1 truncate">
                          {u.name}{" "}
                          <span className="text-xs text-muted-foreground">
                            (@{u.username} · {u.role})
                          </span>
                        </span>
                      </label>
                    ))}
                </div>
              )}
            </div>
            <div className="rounded-lg border p-3">
              <Label className="text-sm font-medium">Viewers (optional)</Label>
              <p className="mb-2 text-xs text-muted-foreground">
                Viewers can see all logged hours, comments, and attachments on this task.
              </p>
              {users.filter((u) => u.id !== meId).length === 0 ? (
                <p className="text-sm text-muted-foreground">No other users yet.</p>
              ) : (
                <div className="max-h-40 space-y-1.5 overflow-y-auto">
                  {users
                    .filter((u) => u.id !== meId)
                    .map((u) => (
                      <label
                        key={u.id}
                        className="flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 text-sm hover:bg-muted/40"
                      >
                        <Checkbox
                          checked={editViewers.includes(u.id)}
                          onCheckedChange={() =>
                            setEditViewers((ids) =>
                              ids.includes(u.id) ? ids.filter((x) => x !== u.id) : [...ids, u.id]
                            )
                          }
                        />
                        <span className="min-w-0 flex-1 truncate">
                          {u.name}{" "}
                          <span className="text-xs text-muted-foreground">
                            (@{u.username} · {u.role})
                          </span>
                        </span>
                      </label>
                    ))}
                </div>
              )}
            </div>
            <div className="rounded-lg border p-3">
              <Label className="text-sm font-medium">Requested by (self and/or other users)</Label>
              <p className="mb-2 text-xs text-muted-foreground">
                Everyone listed here can monitor this task&apos;s status and logged hours.
              </p>
              <label className="mb-2 flex cursor-pointer items-center gap-2 rounded-md border bg-muted/20 px-2 py-1.5 text-sm font-medium">
                <Checkbox
                  checked={editRequesters.includes(meId)}
                  onCheckedChange={() =>
                    setEditRequesters((ids) =>
                      ids.includes(meId) ? ids.filter((x) => x !== meId) : [...ids, meId]
                    )
                  }
                />
                <span>Self (you)</span>
              </label>
              <div className="max-h-40 space-y-1.5 overflow-y-auto">
                {users
                  .filter((u) => u.id !== meId)
                  .map((u) => (
                    <label
                      key={u.id}
                      className="flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 text-sm hover:bg-muted/40"
                    >
                      <Checkbox
                        checked={editRequesters.includes(u.id)}
                        onCheckedChange={() =>
                          setEditRequesters((ids) =>
                            ids.includes(u.id) ? ids.filter((x) => x !== u.id) : [...ids, u.id]
                          )
                        }
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {u.name}{" "}
                        <span className="text-xs text-muted-foreground">
                          (@{u.username} · {u.role})
                        </span>
                      </span>
                    </label>
                  ))}
              </div>
            </div>
            <div className="space-y-3 rounded-lg border p-3">
              <label className="flex cursor-pointer items-start gap-2 text-sm font-medium">
                <Checkbox
                  checked={editIsEvent}
                  onCheckedChange={(v) => {
                    const next = v === true;
                    setEditIsEvent(next);
                    if (next) setEditExcludeFromWorkHours(true);
                  }}
                  className="mt-0.5"
                />
                <span>
                  Mark as Event (no duration — e.g. Leave, Office Entry/Exit)
                </span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                <Checkbox
                  checked={editIsEvent || editExcludeFromWorkHours}
                  disabled={editIsEvent}
                  onCheckedChange={(v) => setEditExcludeFromWorkHours(v === true)}
                />
                Non-work / Break task (exclude from work hours — e.g. Lunch, Breakfast)
              </label>
            </div>
            <div className="rounded-lg border p-3">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                <Checkbox checked={editReminder} onCheckedChange={(v) => setEditReminder(v === true)} />
                Remind participants when due
              </label>
              {editReminder && (
                <div className="mt-3 max-w-[12rem] space-y-1.5">
                  <Label htmlFor="edit-reminder-time">Reminder time (IST)</Label>
                  <Input
                    id="edit-reminder-time"
                    type="time"
                    value={editReminderTime}
                    onChange={(e) => setEditReminderTime(e.target.value)}
                  />
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)} disabled={busyId === editTarget?.id}>
              Cancel
            </Button>
            <Button onClick={saveEdit} disabled={busyId === editTarget?.id || !editTitle.trim()}>
              {busyId === editTarget?.id ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Unified Log Effort modal (same as Calendar View) */}
      <QuickLogEffortDialog
        open={effortModalTask !== null}
        onOpenChange={(o) => !o && setEffortModalTask(null)}
        task={effortModalTask}
        users={users}
        onBehalfOf={effortModalTask?.logOnBehalfOf ?? null}
        onSaved={async () => {
          flash(true, "Effort logged");
          router.refresh();
          const list = await fetch(apiPath("/api/tasks"), { cache: "no-store" });
          if (list.ok) {
            const data = await list.json();
            if (Array.isArray(data.tasks)) setTasks(data.tasks);
          }
        }}
      />

      {/* Remove / delete confirmation */}
      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(o) => !o && setRemoveTarget(null)}
        title={removeTarget?.active ? "Pause this task?" : "Delete this task permanently?"}
        description={
          removeTarget?.active
            ? "It will stop creating new periods. You can resume it later or delete it for good."
            : "This removes the task and all its history. This cannot be undone."
        }
        confirmLabel={removeTarget?.active ? "Pause" : "Delete"}
        destructive
        busy={busyId === removeTarget?.id}
        onConfirm={async () => {
          if (removeTarget) await removeTask(removeTarget, !removeTarget.active);
          setRemoveTarget(null);
        }}
      />
    </div>
  );
}

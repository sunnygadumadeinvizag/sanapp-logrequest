"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { apiPath } from "sanapp-common-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Textarea } from "@/components/ui/textarea";
import { DatePicker } from "./DatePicker";
import { EffortBreakdownEditor } from "./EffortBreakdownEditor";
import {
  breakdownBadges,
  breakdownFromSegments,
  defaultEffortBreakdown,
  legacyFlagsFromBreakdown,
  normalizeEffortBreakdown,
  validateEffortBreakdown,
  type EffortBreakdown,
} from "@/lib/effort-breakdown";
import {
  Briefcase,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CopyPlus,
  Eye,
  Home,
  ListTodo,
  Loader2,
  MapPin,
  MessageSquare,
  Palmtree,
  Paperclip,
  Pencil,
  Plus,
  Sparkles,
  Sun,
  Ticket,
  Timer,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";

type SimpleUser = { id: string; username: string; name: string; primaryRole?: string | null };

type EffortEntry = {
  id: string;
  source: "REQUEST" | "TASK";
  targetId: string;
  title: string;
  subtitle: string;
  requestNumber?: number;
  status: string;
  date: string;
  startMin: number | null;
  endMin: number | null;
  actualMinutes: number;
  note: string | null;
  location?: string | null;
  inCampus?: boolean;
  onLeave: boolean;
  beyondHoursOffice: boolean;
  beyondHoursHome: boolean;
  onHoliday: boolean;
  effortBreakdown?: EffortBreakdown;
  excludeFromWorkHours?: boolean;
  isEvent?: boolean;
  taskRecurrence?: string;
  taskIsCreator?: boolean;
  taskActive?: boolean;
  parentTaskId?: string | null;
  parentTaskTitle?: string | null;
  requestedByUser?: SimpleUser | null;
  viewers?: SimpleUser[];
  commentCount?: number;
  periodKey?: string;
  attachments?: { id: string; name: string; size: number }[];
  running?: boolean;
};

type SelectableRequest = {
  id: string;
  number: number;
  code: string;
  title: string;
  status: string;
  categoryName: string;
};

type SelectableTask = {
  id: string;
  title: string;
  recurrence: string;
  recurrenceLabel: string;
  excludeFromWorkHours?: boolean;
  isEvent?: boolean;
  isCreator?: boolean;
  parentTaskId?: string | null;
  parentTaskTitle?: string | null;
};

type DueTaskItem = {
  id: string;
  title: string;
  parentTaskTitle: string | null;
  recurrence: string;
  recurrenceLabel: string;
  isEvent: boolean;
  excludeFromWorkHours: boolean;
  doneForDate: boolean;
  loggedMinutes: number;
  status: "DONE" | "MISSED" | "PENDING";
};

type DayCalendarResp = {
  date: string;
  entries: EffortEntry[];
  totals: {
    totalMinutes: number;
    nonWorkMinutes?: number;
    requestMinutes: number;
    taskMinutes: number;
    count: number;
  };
  dueTasks?: DueTaskItem[];
  requests: SelectableRequest[];
  tasks: SelectableTask[];
  users: SimpleUser[];
};

const CELL_MIN = 15;
const ADD_LANE_PX = 48; // Dedicated always-draggable lane on the right side of the time column

const ZOOMS: { key: string; label: string; cellH: number; mark: number }[] = [
  { key: "15m", label: "15 min", cellH: 26, mark: 15 },
  { key: "30m", label: "30 min", cellH: 21, mark: 30 },
  { key: "1h", label: "1 h", cellH: 18, mark: 60 },
  { key: "2h", label: "2 h", cellH: 12, mark: 120 },
];

function todayIST(): string {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function nowMinIST(): number {
  const t = new Date(Date.now() + 5.5 * 3600 * 1000);
  return t.getUTCHours() * 60 + t.getUTCMinutes();
}

function shiftDate(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function fmtDayHeading(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function fmtMin(min: number): string {
  const clamped = Math.max(0, Math.min(1440, min));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function fmtDuration(mins: number): string {
  if (!mins) return "0m";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

const TIME_START_OPTIONS = Array.from({ length: 288 }, (_, i) => {
  const val = i * 5;
  return { value: String(val), label: fmtMin(val) };
});

const TIME_END_OPTIONS = Array.from({ length: 288 }, (_, i) => {
  const val = (i + 1) * 5;
  return { value: String(val), label: val === 1440 ? "24:00" : fmtMin(val) };
});

type PositionedEntry = EffortEntry & {
  col: number;
  cols: number;
  visStart: number;
  visEnd: number;
};

/**
 * Interval-graph column packing so overlapping parallel efforts on the same day
 * render cleanly side-by-side without hiding each other.
 */
function layoutTimedEntries(entries: EffortEntry[]): PositionedEntry[] {
  const timed = entries
    .filter((e) => e.startMin !== null && e.endMin !== null)
    .map((e) => {
      const s = Math.max(0, Math.min(1425, e.startMin!));
      const end = Math.max(Math.min(1440, s + 15), Math.min(1440, e.endMin!));
      return { ...e, visStart: s, visEnd: end };
    })
    .sort((a, b) => a.visStart - b.visStart || a.visEnd - b.visEnd);

  const result: PositionedEntry[] = [];
  let cluster: typeof timed = [];
  let clusterEnd = -1;

  const flushCluster = () => {
    if (cluster.length === 0) return;
    const colEnds: number[] = [];
    const placed: { item: (typeof timed)[number]; col: number }[] = [];
    for (const item of cluster) {
      let colIdx = colEnds.findIndex((end) => end <= item.visStart);
      if (colIdx === -1) {
        colIdx = colEnds.length;
        colEnds.push(item.visEnd);
      } else {
        colEnds[colIdx] = item.visEnd;
      }
      placed.push({ item, col: colIdx });
    }
    const cols = Math.max(1, colEnds.length);
    for (const p of placed) {
      result.push({ ...p.item, col: p.col, cols });
    }
    cluster = [];
    clusterEnd = -1;
  };

  for (const item of timed) {
    if (cluster.length > 0 && item.visStart >= clusterEnd) {
      flushCluster();
    }
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.visEnd);
  }
  flushCluster();
  return result;
}

function ConditionBadges({ entry, compact = false }: { entry: EffortEntry; compact?: boolean }) {
  const b = entry.effortBreakdown ?? normalizeEffortBreakdown(null, entry, entry.actualMinutes, entry.startMin, entry.endMin);
  const items = breakdownBadges(b, entry.actualMinutes);
  const showNonWork = Boolean(entry.excludeFromWorkHours);
  if (items.length === 0 && !showNonWork) return null;
  const clsFor = (group: "dayType" | "location" | "timing") => {
    if (group === "dayType") {
      return "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200";
    }
    if (group === "timing") {
      return "border-purple-200 bg-purple-50 text-purple-800 dark:border-purple-800 dark:bg-purple-950/50 dark:text-purple-200";
    }
    return "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200";
  };
  return (
    <div className="flex flex-wrap gap-1">
      {showNonWork && (
        <span className="inline-flex items-center rounded border border-amber-300 bg-amber-100/80 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200">
          {compact ? "Break" : "Non-work / Break"}
        </span>
      )}
      {items.map((it, i) => (
        <span
          key={`${it.group}-${i}`}
          className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none ${clsFor(it.group)}`}
        >
          {it.label}
        </span>
      ))}
    </div>
  );
}

export function MyTasksCalendarClient() {
  const [date, setDate] = useState<string>(todayIST);
  const [zoomKey, setZoomKey] = useState<string>("1h");
  const [data, setData] = useState<DayCalendarResp | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Drag selection state
  const [dragRange, setDragRange] = useState<{ startMin: number; endMin: number } | null>(null);
  const dragFromRef = useRef<number | null>(null);
  const isPointerDownRef = useRef(false);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const didInitialScrollRef = useRef(false);

  // Dialog state (create or edit)
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<EffortEntry | null>(null);
  const [source, setSource] = useState<"TASK" | "REQUEST">("TASK");
  const [targetId, setTargetId] = useState<string>("");
  const [formDate, setFormDate] = useState<string>(todayIST);
  const [startMin, setStartMin] = useState<number>(540);
  const [endMin, setEndMin] = useState<number>(600);
  const [actualHours, setActualHours] = useState<string>("1");
  const [actualMins, setActualMins] = useState<string>("0");
  const [note, setNote] = useState<string>("");
  const [location, setLocation] = useState<string>("");
  const [inCampus, setInCampus] = useState<boolean>(true);
  const [onLeave, setOnLeave] = useState<boolean>(false);
  const [beyondHoursOffice, setBeyondHoursOffice] = useState<boolean>(false);
  const [beyondHoursHome, setBeyondHoursHome] = useState<boolean>(false);
  const [onHoliday, setOnHoliday] = useState<boolean>(false);
  const [breakdown, setBreakdown] = useState<EffortBreakdown>(() =>
    defaultEffortBreakdown(540, 600, 60)
  );
  const [requestedByUserId, setRequestedByUserId] = useState<string>("");
  const [selectedViewerIds, setSelectedViewerIds] = useState<string[]>([]);
  const [viewerPickerValue, setViewerPickerValue] = useState<string>("");
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  // Quick personal task creation inside dialog
  const [quickTaskOpen, setQuickTaskOpen] = useState(false);
  const [quickTaskTitle, setQuickTaskTitle] = useState("");
  const [quickTaskParentId, setQuickTaskParentId] = useState("");
  const [quickTaskBusy, setQuickTaskBusy] = useState(false);
  const [closeTaskAfterSave, setCloseTaskAfterSave] = useState(false);
  const [showCompletedDue, setShowCompletedDue] = useState(true);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<EffortEntry | null>(null);
  const [deleting, setDeleting] = useState(false);

  const zoom = ZOOMS.find((z) => z.key === zoomKey) ?? ZOOMS[2];
  const colHeight = ((24 * 60) / CELL_MIN) * zoom.cellH;

  const flash = useCallback((ok: boolean, text: string) => {
    setMsg(ok ? text : null);
    setErr(ok ? null : text);
    setTimeout(() => {
      setMsg(null);
      setErr(null);
    }, 4000);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(apiPath(`/api/tasks/day-calendar?date=${date}`), {
        cache: "no-store",
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setErr(d?.error ?? "Could not load day calendar");
        setData(null);
        return;
      }
      const json: DayCalendarResp = await res.json();
      setData(json);
    } catch {
      setErr("Network error while loading calendar");
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    load();
  }, [load]);

  // Scroll to 08:30 (or earliest entry) on first load
  useEffect(() => {
    if (!data || didInitialScrollRef.current) return;
    const sc = scrollerRef.current;
    if (!sc) return;
    const firstTimed = data.entries.find((e) => e.startMin !== null);
    const focusMin =
      firstTimed?.startMin !== null && firstTimed?.startMin !== undefined
        ? Math.max(0, firstTimed.startMin - 60)
        : 8 * 60 + 30;
    sc.scrollTop = Math.max(0, (focusMin / 1440) * colHeight - 24);
    didInitialScrollRef.current = true;
  }, [data, colHeight]);

  const setActualFromMinutes = (mins: number) => {
    const safe = Math.max(0, Math.min(1440, mins));
    setActualHours(String(Math.floor(safe / 60)));
    setActualMins(String(safe % 60));
  };

  const openCreateDialog = useCallback(
    (sMin: number, eMin: number) => {
      const safeStart = Math.max(0, Math.min(1425, sMin));
      const safeEnd = Math.max(safeStart + 15, Math.min(1440, eMin));
      setEditingEntry(null);
      setFormDate(date);
      setStartMin(safeStart);
      setEndMin(safeEnd);
      setActualFromMinutes(safeEnd - safeStart);
      const defaultSource =
        (data?.tasks.length ?? 0) > 0
          ? "TASK"
          : (data?.requests.length ?? 0) > 0
            ? "REQUEST"
            : "TASK";
      setSource(defaultSource);
      setTargetId(
        defaultSource === "TASK"
          ? data?.tasks[0]?.id ?? ""
          : data?.requests[0]?.id ?? ""
      );
      setNote("");
      setLocation("");
      setInCampus(true);
      setOnLeave(false);
      setBeyondHoursOffice(false);
      setBeyondHoursHome(false);
      setOnHoliday(false);
      setBreakdown(defaultEffortBreakdown(safeStart, safeEnd, safeEnd - safeStart));
      setRequestedByUserId("");
      setSelectedViewerIds([]);
      setViewerPickerValue("");
      setFile(null);
      setFormErr(null);
      setQuickTaskOpen(false);
      setQuickTaskTitle("");
      setQuickTaskParentId("");
      setCloseTaskAfterSave(false);
      setDialogOpen(true);
    },
    [date, data]
  );

  const openCreateDialogForTask = useCallback(
    (task: { id: string; isEvent?: boolean; excludeFromWorkHours?: boolean }) => {
      const isTodaySel = date === todayIST();
      let safeStart = 540;
      let safeEnd = 600;
      if (isTodaySel) {
        const rounded = Math.floor(nowMinIST() / 5) * 5;
        safeStart = Math.max(0, Math.min(1435, rounded >= 60 ? rounded - 60 : 540));
        safeEnd = Math.min(1440, safeStart + 60);
      }
      const isZeroDefault = Boolean(task.isEvent || task.excludeFromWorkHours);
      const defaultActual = isZeroDefault ? 0 : Math.max(5, safeEnd - safeStart);
      setEditingEntry(null);
      setFormDate(date);
      setStartMin(safeStart);
      setEndMin(task.isEvent ? safeStart : safeEnd);
      setActualFromMinutes(defaultActual);
      setSource("TASK");
      setTargetId(task.id);
      setNote("");
      setLocation("");
      setInCampus(true);
      setOnLeave(false);
      setBeyondHoursOffice(false);
      setBeyondHoursHome(false);
      setOnHoliday(false);
      setBreakdown(defaultEffortBreakdown(safeStart, task.isEvent ? safeStart : safeEnd, defaultActual));
      setRequestedByUserId("");
      setSelectedViewerIds([]);
      setViewerPickerValue("");
      setFile(null);
      setFormErr(null);
      setQuickTaskOpen(false);
      setQuickTaskTitle("");
      setQuickTaskParentId("");
      setCloseTaskAfterSave(false);
      setDialogOpen(true);
    },
    [date]
  );

  const openEditDialog = (entry: EffortEntry) => {
    setEditingEntry(entry);
    setSource(entry.source);
    setTargetId(entry.targetId);
    setFormDate(entry.date);
    const sMin = entry.startMin ?? 540;
    const eMin = entry.endMin ?? Math.min(1440, sMin + Math.max(15, entry.actualMinutes || 30));
    setStartMin(sMin);
    setEndMin(eMin);
    const clampedActual = Math.min(entry.actualMinutes ?? eMin - sMin, Math.max(15, eMin - sMin));
    setActualFromMinutes(clampedActual);
    setNote(entry.note ?? "");
    setLocation(entry.location ?? "");
    setInCampus(entry.inCampus ?? true);
    setOnLeave(entry.onLeave);
    setBeyondHoursOffice(entry.beyondHoursOffice);
    setBeyondHoursHome(entry.beyondHoursHome);
    setOnHoliday(entry.onHoliday);
    setBreakdown(
      normalizeEffortBreakdown(entry.effortBreakdown, entry, clampedActual, sMin, eMin)
    );
    setRequestedByUserId(entry.requestedByUser?.id ?? "");
    setSelectedViewerIds((entry.viewers ?? []).map((v) => v.id));
    setViewerPickerValue("");
    setFile(null);
    setFormErr(null);
    setQuickTaskOpen(false);
    setCloseTaskAfterSave(false);
    setDialogOpen(true);
  };

  // Drag-to-select on the single-day grid (and always-free right-hand parallel lane)
  const minFromClientY = useCallback(
    (clientY: number) => {
      const el = gridRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const y = clientY - rect.top;
      const cellIdx = Math.max(0, Math.min(95, Math.floor(y / zoom.cellH)));
      return cellIdx * CELL_MIN;
    },
    [zoom.cellH]
  );

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!isPointerDownRef.current || dragFromRef.current === null) return;
      const cur = minFromClientY(e.clientY);
      const from = dragFromRef.current;
      const s = Math.min(from, cur);
      const end = Math.min(1440, Math.max(from, cur) + CELL_MIN);
      setDragRange({ startMin: s, endMin: end });
    };
    const onUp = () => {
      if (!isPointerDownRef.current) return;
      isPointerDownRef.current = false;
      const from = dragFromRef.current;
      dragFromRef.current = null;
      setDragRange((cur) => {
        if (cur) {
          openCreateDialog(cur.startMin, cur.endMin);
        } else if (from !== null) {
          openCreateDialog(from, Math.min(1440, from + 30));
        }
        return null;
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [minFromClientY, openCreateDialog]);

  const handleGridPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const min = minFromClientY(e.clientY);
    isPointerDownRef.current = true;
    dragFromRef.current = min;
    setDragRange({ startMin: min, endMin: Math.min(1440, min + CELL_MIN) });
  };

  async function handleQuickCreateTask() {
    if (!quickTaskTitle.trim()) return;
    setQuickTaskBusy(true);
    setFormErr(null);
    try {
      const res = await fetch(apiPath("/api/tasks"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: quickTaskTitle.trim(),
          recurrence: "OPEN",
          reminderEnabled: false,
          parentTaskId: quickTaskParentId || null,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setFormErr(d?.error ?? "Could not create task");
        return;
      }
      const createdId = d.task?.id;
      await load();
      if (createdId) {
        setSource("TASK");
        setTargetId(createdId);
      }
      setQuickTaskTitle("");
      setQuickTaskParentId("");
      setQuickTaskOpen(false);
    } finally {
      setQuickTaskBusy(false);
    }
  }

  const selectedTaskObj =
    (editingEntry ? editingEntry.source === "TASK" : source === "TASK")
      ? data?.tasks.find((t) => t.id === targetId)
      : undefined;
  const isEventSelected = editingEntry
    ? selectedTaskObj
      ? Boolean(selectedTaskObj.isEvent)
      : Boolean(editingEntry.isEvent)
    : Boolean(source === "TASK" && selectedTaskObj?.isEvent);
  const isNonWorkSelected = editingEntry
    ? selectedTaskObj
      ? Boolean(selectedTaskObj.excludeFromWorkHours)
      : Boolean(editingEntry.excludeFromWorkHours)
    : Boolean(selectedTaskObj?.excludeFromWorkHours);
  const canCloseSelectedTask = editingEntry
    ? editingEntry.source === "TASK" &&
      Boolean(
        selectedTaskObj ? selectedTaskObj.isCreator : editingEntry.taskIsCreator
      ) &&
      editingEntry.taskActive !== false &&
      ((selectedTaskObj?.recurrence ?? editingEntry.taskRecurrence) === "OPEN" ||
        (selectedTaskObj?.recurrence ?? editingEntry.taskRecurrence) === "ONE_TIME")
    : source === "TASK" &&
      Boolean(selectedTaskObj?.isCreator) &&
      (selectedTaskObj?.recurrence === "OPEN" || selectedTaskObj?.recurrence === "ONE_TIME");

  const slotSpan = Math.max(0, endMin - startMin);
  const totalActual = (Number(actualHours) || 0) * 60 + (Number(actualMins) || 0);
  const effortExceedsSlot = slotSpan > 0 && totalActual > slotSpan;
  const breakdownError =
    (isNonWorkSelected || isEventSelected) && totalActual === 0
      ? null
      : validateEffortBreakdown(breakdown, totalActual);

  const syncBreakdownTotal = (nextActual: number, sMin = startMin, eMin = endMin, slotChanged = false) => {
    setBreakdown((prev) => {
      const safe = Math.max(0, Math.round(nextActual || 0));
      const segs = prev.segments ?? [];
      if (segs.length === 0) {
        return defaultEffortBreakdown(sMin, eMin, safe);
      }
      // When the time slot changes and the user only has 1 segment, auto-update timing vs 09:00–18:00
      if (slotChanged && segs.length === 1) {
        return defaultEffortBreakdown(sMin, eMin, safe, segs[0].dayType, segs[0].location);
      }
      if (segs.length === 1) {
        return breakdownFromSegments([{ ...segs[0], minutes: safe }]);
      }
      const oldSum = segs.reduce((acc, s) => acc + Math.max(0, s.minutes || 0), 0);
      if (oldSum <= 0) {
        const base = Math.floor(safe / segs.length);
        const rem = safe - base * segs.length;
        return breakdownFromSegments(
          segs.map((s, idx) => ({ ...s, minutes: base + (idx === 0 ? rem : 0) }))
        );
      }
      let assigned = 0;
      return breakdownFromSegments(
        segs.map((s, idx) => {
          if (idx === segs.length - 1) {
            return { ...s, minutes: Math.max(0, safe - assigned) };
          }
          const val = Math.round(((s.minutes || 0) / oldSum) * safe);
          assigned += val;
          return { ...s, minutes: val };
        })
      );
    });
  };

  const handleStartMinChange = (nextStart: number) => {
    setStartMin(nextStart);
    const nextEnd = endMin <= nextStart ? Math.min(1440, nextStart + 5) : endMin;
    if (nextEnd !== endMin) setEndMin(nextEnd);
    const nextSpan = nextEnd - nextStart;
    const nextActual = totalActual > nextSpan && nextSpan > 0 ? nextSpan : totalActual;
    if (nextActual !== totalActual) setActualFromMinutes(nextActual);
    syncBreakdownTotal(nextActual, nextStart, nextEnd, true);
  };

  const handleEndMinChange = (nextEnd: number) => {
    setEndMin(nextEnd);
    const nextSpan = nextEnd - startMin;
    const nextActual = totalActual > nextSpan && nextSpan > 0 ? nextSpan : totalActual;
    if (nextActual !== totalActual) setActualFromMinutes(nextActual);
    syncBreakdownTotal(nextActual, startMin, nextEnd, true);
  };

  async function handleSave() {
    setFormErr(null);
    if (!editingEntry && !targetId) {
      setFormErr(source === "TASK" ? "Select a task first" : "Select an assigned request first");
      return;
    }
    if (!isEventSelected && endMin <= startMin) {
      setFormErr("End time must be after start time");
      return;
    }
    if (
      !isEventSelected &&
      (!Number.isFinite(totalActual) ||
        (isNonWorkSelected ? totalActual < 0 : totalActual <= 0) ||
        totalActual > 1440)
    ) {
      setFormErr(
        isNonWorkSelected
          ? "Actual effort must be between 0 minutes and 24 hours"
          : "Actual effort must be between 1 minute and 24 hours"
      );
      return;
    }
    if (!isEventSelected && totalActual > slotSpan) {
      setFormErr(
        `Actual effort (${fmtDuration(totalActual)}) cannot exceed the selected duration (${fmtDuration(slotSpan)})`
      );
      return;
    }
    if (breakdownError) {
      setFormErr(breakdownError);
      return;
    }
    const derived = legacyFlagsFromBreakdown(breakdown);

    setSaving(true);
    try {
      let res: Response;
      if (editingEntry) {
        res = await fetch(apiPath("/api/tasks/day-calendar"), {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            source: editingEntry.source,
            id: editingEntry.id,
            targetId: targetId || editingEntry.targetId,
            date: formDate,
            isEvent: isEventSelected,
            startMin,
            endMin: isEventSelected ? startMin : endMin,
            actualMinutes: isEventSelected ? 0 : totalActual,
            note,
            location: editingEntry.source === "REQUEST" ? location : undefined,
            inCampus: editingEntry.source === "REQUEST" ? inCampus : undefined,
            onLeave: derived.onLeave,
            beyondHoursOffice: derived.beyondHoursOffice,
            beyondHoursHome: derived.beyondHoursHome,
            onHoliday: derived.onHoliday,
            effortBreakdown: breakdown,
            requestedByUserId: requestedByUserId || null,
            viewerIds: selectedViewerIds,
            closeTask: canCloseSelectedTask && closeTaskAfterSave,
          }),
        });
      } else if (source === "TASK" && file) {
        const fd = new FormData();
        fd.set("source", "TASK");
        fd.set("targetId", targetId);
        fd.set("date", formDate);
        if (isEventSelected) fd.set("isEvent", "true");
        fd.set("startMin", String(startMin));
        fd.set("endMin", String(isEventSelected ? startMin : endMin));
        fd.set("actualMinutes", String(isEventSelected ? 0 : totalActual));
        fd.set("note", note);
        fd.set("onLeave", String(derived.onLeave));
        fd.set("beyondHoursOffice", String(derived.beyondHoursOffice));
        fd.set("beyondHoursHome", String(derived.beyondHoursHome));
        fd.set("onHoliday", String(derived.onHoliday));
        fd.set("effortBreakdown", JSON.stringify(breakdown));
        if (requestedByUserId) fd.set("requestedByUserId", requestedByUserId);
        if (selectedViewerIds.length > 0) fd.set("viewerIds", JSON.stringify(selectedViewerIds));
        if (canCloseSelectedTask && closeTaskAfterSave) fd.set("closeTask", "true");
        fd.set("file", file);
        res = await fetch(apiPath("/api/tasks/day-calendar"), { method: "POST", body: fd });
      } else {
        res = await fetch(apiPath("/api/tasks/day-calendar"), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            source,
            targetId,
            date: formDate,
            isEvent: isEventSelected,
            startMin,
            endMin: isEventSelected ? startMin : endMin,
            actualMinutes: isEventSelected ? 0 : totalActual,
            note,
            location: source === "REQUEST" ? location : undefined,
            inCampus: source === "REQUEST" ? inCampus : undefined,
            onLeave: derived.onLeave,
            beyondHoursOffice: derived.beyondHoursOffice,
            beyondHoursHome: derived.beyondHoursHome,
            onHoliday: derived.onHoliday,
            effortBreakdown: breakdown,
            requestedByUserId: requestedByUserId || null,
            viewerIds: selectedViewerIds,
            closeTask: canCloseSelectedTask && closeTaskAfterSave,
          }),
        });
      }

      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormErr(
          d?.error === "invalid_breakdown"
            ? d?.detail ?? "Please check your 3-level effort split minutes."
            : d?.error === "effort_exceeds_slot_duration"
              ? "Actual effort cannot exceed the selected time window duration."
            : d?.error === "file_too_large"
              ? "PDF must be 1 MB or smaller"
              : d?.error === "unsupported_type"
                ? "Only PDF attachments are allowed"
                : d?.error ?? "Could not save effort"
        );
        return;
      }

      setDialogOpen(false);
      if (formDate !== date) {
        setDate(formDate);
      } else {
        await load();
      }
      flash(true, editingEntry ? "Effort updated" : "Effort logged");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const qs = new URLSearchParams({ source: deleteTarget.source, id: deleteTarget.id });
      const res = await fetch(apiPath(`/api/tasks/day-calendar?${qs}`), { method: "DELETE" });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        flash(false, d?.error ?? "Could not delete effort");
      } else {
        setDeleteTarget(null);
        setDialogOpen(false);
        await load();
        flash(true, "Effort removed");
      }
    } finally {
      setDeleting(false);
    }
  }

  const entries = useMemo(() => data?.entries ?? [], [data]);
  const positioned = useMemo(() => layoutTimedEntries(entries), [entries]);
  const unscheduled = useMemo(
    () => entries.filter((e) => e.startMin === null || e.endMin === null),
    [entries]
  );

  const mainTaskOptions = useMemo(
    () => (data?.tasks ?? []).filter((t) => !t.parentTaskId),
    [data?.tasks]
  );

  const taskOptions = useMemo(() => {
    const all = data?.tasks ?? [];
    const mains = all.filter((t) => !t.parentTaskId);
    const mainIds = new Set(mains.map((m) => m.id));
    const ordered: SelectableTask[] = [];
    for (const m of mains) {
      ordered.push(m);
      for (const s of all) {
        if (s.parentTaskId === m.id) ordered.push(s);
      }
    }
    for (const s of all) {
      if (s.parentTaskId && !mainIds.has(s.parentTaskId)) ordered.push(s);
    }
    return ordered.map((t) => ({
      value: t.id,
      label: t.parentTaskTitle ? `${t.parentTaskTitle} › ${t.title}` : t.title,
      description: t.parentTaskTitle ? `Sub-task · ${t.recurrenceLabel}` : `Main task · ${t.recurrenceLabel}`,
      keywords: `${t.title} ${t.parentTaskTitle ?? ""} ${t.recurrenceLabel} ${t.excludeFromWorkHours ? "break" : ""}`,
    }));
  }, [data?.tasks]);

  const requestOptions = useMemo(
    () =>
      (data?.requests ?? []).map((r) => ({
        value: r.id,
        label: `${r.code} — ${r.title}`,
        description: `${r.categoryName} · ${r.status}`,
        keywords: `${r.code} ${r.title} ${r.categoryName}`,
      })),
    [data?.requests]
  );

  const editTaskOptions = useMemo(() => {
    if (!editingEntry || editingEntry.source !== "TASK") return taskOptions;
    if (taskOptions.some((o) => o.value === editingEntry.targetId)) return taskOptions;
    return [
      {
        value: editingEntry.targetId,
        label: editingEntry.parentTaskTitle
          ? `${editingEntry.parentTaskTitle} › ${editingEntry.title}`
          : editingEntry.title,
        description: editingEntry.subtitle,
        keywords: editingEntry.title,
      },
      ...taskOptions,
    ];
  }, [editingEntry, taskOptions]);

  const editRequestOptions = useMemo(() => {
    if (!editingEntry || editingEntry.source !== "REQUEST") return requestOptions;
    if (requestOptions.some((o) => o.value === editingEntry.targetId)) return requestOptions;
    return [
      {
        value: editingEntry.targetId,
        label: editingEntry.requestNumber
          ? `REQ-${String(editingEntry.requestNumber).padStart(4, "0")} — ${editingEntry.title}`
          : editingEntry.title,
        description: editingEntry.subtitle,
        keywords: editingEntry.title,
      },
      ...requestOptions,
    ];
  }, [editingEntry, requestOptions]);

  const dueTasks = useMemo(() => data?.dueTasks ?? [], [data?.dueTasks]);
  const duePendingCount = useMemo(() => dueTasks.filter((t) => !t.doneForDate).length, [dueTasks]);
  const dueDoneCount = useMemo(() => dueTasks.filter((t) => t.doneForDate).length, [dueTasks]);
  const visibleDueTasks = useMemo(
    () => (showCompletedDue ? dueTasks : dueTasks.filter((t) => !t.doneForDate)),
    [dueTasks, showCompletedDue]
  );

  const userOptions = useMemo(
    () =>
      (data?.users ?? []).map((u) => ({
        value: u.id,
        label: `${u.name} (${u.username})`,
        description: u.primaryRole ?? undefined,
        keywords: `${u.name} ${u.username}`,
      })),
    [data?.users]
  );

  const userById = useMemo(() => {
    const map = new Map<string, SimpleUser>();
    for (const u of data?.users ?? []) map.set(u.id, u);
    return map;
  }, [data?.users]);

  const availableViewerOptions = useMemo(
    () => userOptions.filter((o) => !selectedViewerIds.includes(o.value)),
    [userOptions, selectedViewerIds]
  );

  const isToday = date === todayIST();
  const currentMin = nowMinIST();

  const dayFlags = useMemo(() => {
    return {
      onLeave: entries.some((e) => e.onLeave),
      onHoliday: entries.some((e) => e.onHoliday),
      beyondOffice: entries.some((e) => e.beyondHoursOffice),
      beyondHome: entries.some((e) => e.beyondHoursHome),
    };
  }, [entries]);

  return (
    <div className="space-y-4">
      {/* Top Day Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-3.5 py-2.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-md border">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-r-none border-r"
              onClick={() => setDate((d) => shiftDate(d, -1))}
              title="Previous day"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant={isToday ? "secondary" : "ghost"}
              size="sm"
              className="h-8 rounded-none border-r px-3 text-xs font-medium"
              onClick={() => setDate(todayIST())}
            >
              Today
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-l-none"
              onClick={() => setDate((d) => shiftDate(d, 1))}
              title="Next day"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <DatePicker value={date} onChange={setDate} aria-label="Jump to date" />
          <div className="ml-1 flex items-center gap-1.5 text-sm font-semibold tracking-tight">
            <CalendarDays className="h-4 w-4 text-primary" />
            <span>{fmtDayHeading(date)}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-md border bg-muted/40 p-0.5">
            {ZOOMS.map((z) => (
              <button
                key={z.key}
                type="button"
                onClick={() => setZoomKey(z.key)}
                className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
                  zoomKey === z.key
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {z.label}
              </button>
            ))}
          </div>
          <Button type="button" size="sm" className="h-8" onClick={() => openCreateDialog(540, 600)}>
            <Plus className="mr-1 h-4 w-4" /> Log Effort
          </Button>
        </div>
      </div>

      {msg && (
        <div className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {err}
        </div>
      )}

      {/* Compact Summary Strip */}
      <div className="grid gap-3 sm:grid-cols-5">
        <div className="rounded-lg border bg-card px-3.5 py-2.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Work Effort
          </p>
          <p className="mt-0.5 text-xl font-bold tracking-tight text-primary">
            {fmtDuration(data?.totals.totalMinutes ?? 0)}
          </p>
        </div>
        <div className="rounded-lg border border-l-4 border-l-emerald-500 bg-card px-3.5 py-2.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Task Work
          </p>
          <p className="mt-0.5 text-xl font-bold tracking-tight">
            {fmtDuration(data?.totals.taskMinutes ?? 0)}
          </p>
        </div>
        <div className="rounded-lg border border-l-4 border-l-blue-500 bg-card px-3.5 py-2.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Request Work
          </p>
          <p className="mt-0.5 text-xl font-bold tracking-tight">
            {fmtDuration(data?.totals.requestMinutes ?? 0)}
          </p>
        </div>
        <div className="rounded-lg border border-l-4 border-l-amber-400 bg-card px-3.5 py-2.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Non-work / Break
          </p>
          <p className="mt-0.5 text-xl font-bold tracking-tight text-amber-700 dark:text-amber-300">
            {fmtDuration(data?.totals.nonWorkMinutes ?? 0)}
          </p>
        </div>
        <div className="rounded-lg border bg-card px-3.5 py-2.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Entries &amp; Flags
          </p>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
            <span className="text-xl font-bold tracking-tight">{data?.totals.count ?? 0}</span>
            {dayFlags.onLeave && <Badge variant="outline">Leave</Badge>}
            {dayFlags.onHoliday && <Badge variant="destructive">Holiday</Badge>}
            {(dayFlags.beyondOffice || dayFlags.beyondHome) && (
              <Badge variant="secondary">Beyond Hrs</Badge>
            )}
          </div>
        </div>
      </div>

      {/* Due & Daily Tasks — 1-click to log effort */}
      {dueTasks.length > 0 && (
        <div className="rounded-lg border bg-card p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Due &amp; Daily Tasks
              </p>
              <Badge variant={duePendingCount > 0 ? "secondary" : "outline"} className="text-[10px]">
                {duePendingCount} pending · {dueDoneCount} done
              </Badge>
            </div>
            {dueDoneCount > 0 && (
              <button
                type="button"
                onClick={() => setShowCompletedDue((v) => !v)}
                className="text-[11px] font-medium text-primary hover:underline"
              >
                {showCompletedDue ? "Hide done" : `Show done (${dueDoneCount})`}
              </button>
            )}
          </div>
          {visibleDueTasks.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              All due &amp; daily tasks are logged for {date}.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {visibleDueTasks.map((t) => {
                const displayName = t.parentTaskTitle ? `${t.parentTaskTitle} › ${t.title}` : t.title;
                if (t.doneForDate) {
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => openCreateDialogForTask(t)}
                      title={`Already logged for ${date}. Click to log again.`}
                      className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-left text-xs text-emerald-900 transition hover:bg-emerald-100/80 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      <span className="truncate font-medium">{displayName}</span>
                      <span className="shrink-0 rounded bg-emerald-100 px-1 py-px text-[10px] font-semibold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
                        {t.isEvent ? "Logged" : t.loggedMinutes > 0 ? fmtDuration(t.loggedMinutes) : "Done"}
                      </span>
                    </button>
                  );
                }
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => openCreateDialogForTask(t)}
                    title={`Click to log ${t.isEvent ? "event" : "effort"} for ${date}`}
                    className={`inline-flex max-w-full items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-left text-xs transition ${
                      t.status === "MISSED"
                        ? "border-destructive/50 bg-destructive/5 text-foreground hover:bg-destructive/10"
                        : t.isEvent
                          ? "border-violet-300 bg-violet-50/70 text-violet-950 hover:bg-violet-100/80 dark:border-violet-800 dark:bg-violet-950/30 dark:text-violet-100"
                          : "border-amber-300 bg-amber-50/60 text-foreground hover:bg-amber-100/70 dark:border-amber-800 dark:bg-amber-950/25"
                    }`}
                  >
                    <span className="truncate font-medium">{displayName}</span>
                    <Badge
                      variant="outline"
                      className={`shrink-0 px-1 py-0 text-[9px] font-semibold ${
                        t.isEvent
                          ? "border-violet-300 text-violet-700 dark:text-violet-300"
                          : t.status === "MISSED"
                            ? "border-destructive/50 text-destructive"
                            : ""
                      }`}
                    >
                      {t.isEvent ? "Event" : t.status === "MISSED" ? "Missed" : t.recurrenceLabel}
                    </Badge>
                    <span className="shrink-0 text-[10px] font-semibold text-primary">+ Log</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Unscheduled / All-Day Efforts */}
      {unscheduled.length > 0 && (
        <div className="rounded-lg border bg-card p-3">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Unscheduled Efforts on {date} — assign a time window via Edit
          </p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {unscheduled.map((entry) => (
              <div
                key={`${entry.source}-${entry.id}`}
                className="flex flex-col justify-between gap-2 rounded-md border border-l-4 border-l-emerald-500 bg-background p-2.5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-semibold">{entry.title}</span>
                    <Badge variant="secondary" className="shrink-0 text-[10px]">
                      Effort: {fmtDuration(entry.actualMinutes)}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{entry.subtitle}</p>
                  {entry.note && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{entry.note}</p>}
                  <div className="mt-1.5">
                    <ConditionBadges entry={entry} compact />
                  </div>
                </div>
                <div className="flex items-center justify-end gap-1">
                  <Link
                    href={`/tasks/effort/${entry.id}?source=${entry.source}`}
                    className="inline-flex h-7 items-center gap-1 rounded px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <MessageSquare className="h-3 w-3" /> {entry.commentCount ?? 0}
                  </Link>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs"
                    onClick={() => openEditDialog(entry)}
                  >
                    <Pencil className="mr-1 h-3 w-3" /> Edit
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                    onClick={() => setDeleteTarget(entry)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Split: Single-Day Drag Timeline + Right Effort Cards Panel */}
      <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
        {/* Left: Single-Day Vertical Time Grid */}
        <div className="overflow-hidden rounded-lg border bg-card shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-3.5 py-2 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-3">
              <span>Drag anywhere — or in the right-edge <strong>+ lane</strong> — to log parallel effort</span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Task
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-blue-500" /> Request
              </span>
            </div>
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          </div>

          <div
            ref={scrollerRef}
            className="relative overflow-y-auto select-none"
            style={{ maxHeight: "66vh" }}
          >
            <div className="flex" style={{ height: colHeight }}>
              {/* Time Gutter */}
              <div
                className="relative shrink-0 border-r bg-muted/20 text-[10px] text-muted-foreground"
                style={{ width: 52, height: colHeight }}
              >
                {Array.from({ length: (24 * 60) / zoom.mark }, (_, i) => {
                  const min = i * zoom.mark;
                  const top = (min / 1440) * colHeight;
                  return (
                    <div
                      key={min}
                      className="absolute right-1.5 -translate-y-1/2 font-mono"
                      style={{ top }}
                    >
                      {fmtMin(min)}
                    </div>
                  );
                })}
              </div>

              {/* Single-Day Interactive Column */}
              <div
                ref={gridRef}
                onPointerDown={handleGridPointerDown}
                className="relative flex-1 cursor-crosshair bg-background"
                style={{ height: colHeight }}
              >
                {/* Grid Lines */}
                {Array.from({ length: (24 * 60) / CELL_MIN }, (_, i) => {
                  const min = i * CELL_MIN;
                  const isHour = min % 60 === 0;
                  const isHalf = min % 30 === 0;
                  return (
                    <div
                      key={min}
                      className={`pointer-events-none absolute inset-x-0 border-t ${
                        isHour
                          ? "border-border/80"
                          : isHalf
                            ? "border-border/40"
                            : "border-border/15"
                      }`}
                      style={{ top: i * zoom.cellH }}
                    />
                  );
                })}

                {/* Always-open Parallel Drag Lane on the Right Edge */}
                <div
                  className="pointer-events-none absolute inset-y-0 right-0 z-0 border-l border-dashed border-border/80 bg-muted/15"
                  style={{ width: ADD_LANE_PX }}
                  title="Drag here to add parallel effort"
                >
                  <div className="sticky top-2 flex flex-col items-center justify-center gap-0.5 pt-2 text-[9px] font-medium uppercase tracking-wider text-muted-foreground/80">
                    <Plus className="h-3 w-3" />
                    <span className="[writing-mode:vertical-rl]">Add</span>
                  </div>
                </div>

                {/* Current Time Line (Today) */}
                {isToday && (
                  <div
                    className="pointer-events-none absolute inset-x-0 z-20 border-t-2 border-red-500"
                    style={{ top: (currentMin / 1440) * colHeight }}
                  >
                    <span className="absolute -top-2 left-1 rounded bg-red-500 px-1 text-[9px] font-semibold text-white">
                      {fmtMin(currentMin)}
                    </span>
                  </div>
                )}

                {/* Active Drag Selection */}
                {dragRange && (
                  <div
                    className="pointer-events-none absolute z-30 rounded-md border-2 border-primary bg-primary/10 p-1.5"
                    style={{
                      left: 4,
                      right: 4,
                      top: (dragRange.startMin / 1440) * colHeight,
                      height: Math.max(
                        zoom.cellH,
                        ((dragRange.endMin - dragRange.startMin) / 1440) * colHeight
                      ),
                    }}
                  >
                    <span className="inline-block rounded bg-primary px-1.5 py-0.5 text-[11px] font-semibold text-primary-foreground shadow">
                      {fmtMin(dragRange.startMin)} – {fmtMin(dragRange.endMin)} (
                      {fmtDuration(dragRange.endMin - dragRange.startMin)})
                    </span>
                  </div>
                )}

                {/* Cards Container (leaves ADD_LANE_PX always free for parallel drag) */}
                <div
                  className="pointer-events-none absolute inset-y-0 left-0"
                  style={{ right: ADD_LANE_PX + 2 }}
                >
                  {positioned.map((entry) => {
                    const top = (entry.visStart / 1440) * colHeight;
                    const height = Math.max(
                      36,
                      ((entry.visEnd - entry.visStart) / 1440) * colHeight
                    );
                    const widthPct = 100 / entry.cols;
                    const leftPct = entry.col * widthPct;
                    const isReq = entry.source === "REQUEST";
                    const span = entry.visEnd - entry.visStart;

                    return (
                      <div
                        key={`${entry.source}-${entry.id}`}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditDialog(entry);
                        }}
                        className={`group pointer-events-auto absolute z-10 cursor-pointer overflow-hidden rounded-md border border-l-4 bg-card p-1.5 shadow-xs transition-all hover:z-20 hover:shadow-md ${
                          entry.excludeFromWorkHours
                            ? "border-dashed border-amber-300 border-l-amber-400 bg-amber-50/40 dark:border-amber-800 dark:bg-amber-950/20"
                            : isReq
                              ? "border-border border-l-blue-500"
                              : "border-border border-l-emerald-500"
                        }`}
                        style={{
                          top: top + 1,
                          height: height - 2,
                          left: `calc(${leftPct}% + 3px)`,
                          width: `calc(${widthPct}% - 5px)`,
                        }}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1">
                              <span
                                className={`shrink-0 rounded px-1 py-px text-[9px] font-semibold uppercase tracking-wide ${
                                  isReq
                                    ? "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200"
                                    : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                                }`}
                              >
                                {isReq ? `REQ-${entry.requestNumber}` : "TASK"}
                              </span>
                              <span className="truncate text-xs font-semibold">{entry.title}</span>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-muted-foreground">
                              <span className="font-mono">
                                {fmtMin(entry.visStart)}–{fmtMin(entry.visEnd)} ({fmtDuration(span)})
                              </span>
                              <span className="font-semibold text-foreground">
                                Effort: {fmtDuration(entry.actualMinutes)}
                              </span>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                            <button
                              type="button"
                              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-primary"
                              title="Add parallel effort in this exact slot"
                              onClick={(e) => {
                                e.stopPropagation();
                                openCreateDialog(entry.visStart, entry.visEnd);
                              }}
                            >
                              <CopyPlus className="h-3.5 w-3.5" />
                            </button>
                            <Link
                              href={`/tasks/effort/${entry.id}?source=${entry.source}`}
                              onClick={(e) => e.stopPropagation()}
                              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                              title="Open detail & comments"
                            >
                              <MessageSquare className="h-3.5 w-3.5" />
                            </Link>
                            <button
                              type="button"
                              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                              title="Edit effort"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditDialog(entry);
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              className="rounded p-0.5 text-destructive hover:bg-muted"
                              title="Delete effort"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeleteTarget(entry);
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {height >= 64 && (
                          <div className="mt-1 space-y-1">
                            <ConditionBadges entry={entry} compact />
                            {entry.note && (
                              <p className="line-clamp-2 text-[10px] text-muted-foreground">
                                {entry.note}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Chronological Day Effort Cards */}
        <div className="flex flex-col rounded-lg border bg-card shadow-xs">
          <div className="flex items-center justify-between border-b px-3.5 py-2.5">
            <div>
              <h2 className="text-sm font-semibold">Effort Cards ({entries.length})</h2>
              <p className="text-[11px] text-muted-foreground">
                Tasks &amp; requests synced for {date}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              onClick={() => openCreateDialog(540, 600)}
            >
              <Plus className="mr-1 h-3.5 w-3.5" /> Add
            </Button>
          </div>

          <div className="flex-1 space-y-2.5 overflow-y-auto p-3" style={{ maxHeight: "66vh" }}>
            {entries.length === 0 ? (
              <div className="rounded-md border border-dashed p-6 text-center text-xs text-muted-foreground">
                No effort logged on {date} yet. Drag on the timeline or click{" "}
                <strong>Log Effort</strong> to add work.
              </div>
            ) : (
              entries.map((entry) => {
                const isReq = entry.source === "REQUEST";
                const hasSlot = entry.startMin !== null && entry.endMin !== null;
                const span = hasSlot ? Math.max(0, entry.endMin! - entry.startMin!) : null;

                return (
                  <div
                    key={`card-${entry.source}-${entry.id}`}
                    className={`rounded-lg border border-l-4 bg-background p-3 transition-shadow hover:shadow-xs ${
                      entry.excludeFromWorkHours
                        ? "border-dashed border-l-amber-400"
                        : isReq
                          ? "border-l-blue-500"
                          : "border-l-emerald-500"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant={isReq ? "secondary" : "outline"} className="text-[10px]">
                            {isReq ? (
                              <span className="inline-flex items-center gap-1">
                                <Ticket className="h-3 w-3 text-blue-600" /> REQ-{entry.requestNumber}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1">
                                <ListTodo className="h-3 w-3 text-emerald-600" /> Task
                              </span>
                            )}
                          </Badge>
                          {entry.running && (
                            <Badge variant="destructive" className="text-[10px]">
                              Running
                            </Badge>
                          )}
                        </div>
                        <Link
                          href={isReq ? `/requests/${entry.targetId}` : `/tasks/${entry.targetId}`}
                          className="mt-1 block text-sm font-semibold leading-snug hover:underline"
                        >
                          {entry.title}
                        </Link>
                        <p className="text-[11px] text-muted-foreground">{entry.subtitle}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        {hasSlot && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            onClick={() => openCreateDialog(entry.startMin!, entry.endMin!)}
                            title="Add parallel effort in same duration"
                          >
                            <CopyPlus className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          onClick={() => openEditDialog(entry)}
                          title="Edit effort"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-destructive hover:text-destructive"
                          onClick={() => setDeleteTarget(entry)}
                          title="Remove effort"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    {/* Clear Duration vs Actual Effort Row */}
                    <div className="mt-2 grid grid-cols-2 gap-2 rounded-md border bg-muted/25 px-2.5 py-1.5 text-[11px]">
                      <div>
                        <span className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                          <Clock className="h-3 w-3" /> Duration
                        </span>
                        <span className="font-mono font-medium">
                          {hasSlot ? `${fmtMin(entry.startMin!)}–${fmtMin(entry.endMin!)}` : "—"}
                        </span>
                        {span !== null && (
                          <span className="ml-1 text-muted-foreground">({fmtDuration(span)})</span>
                        )}
                      </div>
                      <div>
                        <span className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                          <Timer className="h-3 w-3" /> Actual Effort
                        </span>
                        <span className="font-semibold text-primary">
                          {fmtDuration(entry.actualMinutes)}
                        </span>
                      </div>
                    </div>

                    {/* Requested By & Viewers */}
                    {(entry.requestedByUser || (entry.viewers && entry.viewers.length > 0)) && (
                      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                        {entry.requestedByUser && (
                          <span className="inline-flex items-center gap-1">
                            <UserCheck className="h-3 w-3" /> Req by:{" "}
                            <strong className="font-medium text-foreground">
                              {entry.requestedByUser.name}
                            </strong>
                          </span>
                        )}
                        {entry.viewers && entry.viewers.length > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <Eye className="h-3 w-3" /> {entry.viewers.length} viewer
                            {entry.viewers.length > 1 ? "s" : ""}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Conditions & Location */}
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      <ConditionBadges entry={entry} />
                      {isReq && entry.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3" />
                          {entry.location} ({entry.inCampus ? "In campus" : "Off campus"})
                        </span>
                      )}
                      {entry.attachments && entry.attachments.length > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <Paperclip className="h-3 w-3" />
                          {entry.attachments.length} PDF
                        </span>
                      )}
                    </div>

                    {entry.note && (
                      <p className="mt-2 whitespace-pre-wrap rounded bg-muted/35 p-2 text-xs text-foreground/90">
                        {entry.note}
                      </p>
                    )}

                    <div className="mt-2 flex items-center justify-between border-t pt-2">
                      <Link
                        href={`/tasks/effort/${entry.id}?source=${entry.source}`}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        Comments &amp; Details
                        {(entry.commentCount ?? 0) > 0 && (
                          <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                            {entry.commentCount}
                          </Badge>
                        )}
                      </Link>
                      {hasSlot && (
                        <button
                          type="button"
                          onClick={() => openCreateDialog(entry.startMin!, entry.endMin!)}
                          className="text-[11px] font-medium text-muted-foreground hover:text-primary"
                        >
                          + Parallel
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Log / Edit Effort Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="w-[96vw] max-h-[92vh] overflow-y-auto overflow-x-hidden sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{editingEntry ? "Edit Effort Entry" : "Log Effort"}</DialogTitle>
            <DialogDescription>
              Set the time window (duration) and actual effort spent. Effort cannot exceed the
              selected duration.
            </DialogDescription>
          </DialogHeader>

          <div className="min-w-0 space-y-4 py-1">
            {!editingEntry ? (
              <div className="min-w-0 space-y-3">
                <div className="grid grid-cols-2 gap-2 rounded-md border bg-muted/30 p-1">
                  <button
                    type="button"
                    className={`inline-flex items-center justify-center gap-1.5 rounded py-1.5 text-xs font-medium transition-colors ${
                      source === "TASK"
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                    onClick={() => {
                      setSource("TASK");
                      setTargetId(data?.tasks[0]?.id ?? "");
                    }}
                  >
                    <ListTodo className="h-3.5 w-3.5 text-emerald-600" /> My Task
                  </button>
                  <button
                    type="button"
                    className={`inline-flex items-center justify-center gap-1.5 rounded py-1.5 text-xs font-medium transition-colors ${
                      source === "REQUEST"
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                    onClick={() => {
                      setSource("REQUEST");
                      setTargetId(data?.requests[0]?.id ?? "");
                    }}
                  >
                    <Ticket className="h-3.5 w-3.5 text-blue-600" /> Assigned Request
                  </button>
                </div>

                {source === "TASK" ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-medium">Task</Label>
                      <button
                        type="button"
                        onClick={() => {
                          setQuickTaskOpen((v) => !v);
                          setQuickTaskTitle("");
                          setQuickTaskParentId("");
                        }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                      >
                        <Sparkles className="h-3 w-3" />
                        {quickTaskOpen ? "Cancel" : "+ Quick personal task"}
                      </button>
                    </div>
                    {quickTaskOpen ? (
                      <div className="space-y-2 rounded-md border bg-muted/30 p-2">
                        <div className="flex gap-2">
                          <Input
                            placeholder={
                              quickTaskParentId
                                ? "Sub-task title (e.g. Subject registration changes)"
                                : "e.g. ERP Work or PhD ERP Development"
                            }
                            value={quickTaskTitle}
                            onChange={(e) => setQuickTaskTitle(e.target.value)}
                          />
                          <Button
                            type="button"
                            size="sm"
                            disabled={quickTaskBusy || !quickTaskTitle.trim()}
                            onClick={handleQuickCreateTask}
                          >
                            {quickTaskBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create"}
                          </Button>
                        </div>
                        {mainTaskOptions.length > 0 && (
                          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                            <Label className="shrink-0 text-[11px] text-muted-foreground">
                              Under main task (optional):
                            </Label>
                            <div className="min-w-0 flex-1">
                              <SearchableSelect
                                options={[
                                  { value: "", label: "None — create as Main task" },
                                  ...mainTaskOptions.map((mt) => ({ value: mt.id, label: mt.title })),
                                ]}
                                value={quickTaskParentId}
                                onValueChange={setQuickTaskParentId}
                                placeholder="None — create as Main task"
                                searchPlaceholder="Search main tasks..."
                                className="h-8 text-xs"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <SearchableSelect
                        options={taskOptions}
                        value={targetId}
                        onValueChange={setTargetId}
                        placeholder="Select a task..."
                        searchPlaceholder="Search tasks..."
                        emptyText="No active tasks found — use Quick personal task above"
                      />
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium">Assigned Log Request</Label>
                    <SearchableSelect
                      options={requestOptions}
                      value={targetId}
                      onValueChange={setTargetId}
                      placeholder="Select an assigned request..."
                      searchPlaceholder="Search by REQ-# or title..."
                      emptyText="No assigned requests found"
                    />
                  </div>
                )}
              </div>
            ) : (
              <div
                className={`space-y-2 rounded-md border border-l-4 bg-muted/20 p-2.5 text-sm ${
                  editingEntry.source === "REQUEST"
                    ? "border-l-blue-500"
                    : isEventSelected
                      ? "border-l-violet-500"
                      : "border-l-emerald-500"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge variant={editingEntry.source === "REQUEST" ? "secondary" : "outline"}>
                      {editingEntry.source === "REQUEST"
                        ? `REQ-${editingEntry.requestNumber}`
                        : isEventSelected
                          ? "EVENT"
                          : "TASK"}
                    </Badge>
                    <span className="font-semibold">
                      {editingEntry.source === "REQUEST"
                        ? editRequestOptions.find((o) => o.value === targetId)?.label ?? editingEntry.title
                        : editTaskOptions.find((o) => o.value === targetId)?.label ?? editingEntry.title}
                    </span>
                  </div>
                  <Link
                    href={`/tasks/effort/${editingEntry.id}?source=${editingEntry.source}`}
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    <MessageSquare className="h-3.5 w-3.5" /> Comments ({editingEntry.commentCount ?? 0})
                  </Link>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    {editingEntry.source === "REQUEST"
                      ? "Change Request (if logged under wrong request)"
                      : "Change Task (if logged under wrong task)"}
                  </Label>
                  <SearchableSelect
                    options={
                      editingEntry.source === "REQUEST" ? editRequestOptions : editTaskOptions
                    }
                    value={targetId}
                    onValueChange={setTargetId}
                    placeholder={
                      editingEntry.source === "REQUEST" ? "Select request..." : "Select task..."
                    }
                    searchPlaceholder={
                      editingEntry.source === "REQUEST"
                        ? "Search by REQ-# or title..."
                        : "Search tasks..."
                    }
                    className="h-9 bg-background"
                    maxResults={300}
                  />
                </div>
                {targetId !== editingEntry.targetId && (
                  <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    This effort entry will be moved to the newly selected{" "}
                    {editingEntry.source === "REQUEST" ? "request" : "task"} when you save.
                  </p>
                )}
              </div>
            )}

            {/* Side-by-side Duration (Time Window) vs Actual Effort */}
            <div className="grid min-w-0 gap-3 rounded-lg border bg-muted/15 p-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold">Time Window (Duration)</Label>
                  <Badge variant="outline" className="font-mono text-[10px]">
                    {fmtDuration(slotSpan)}
                  </Badge>
                </div>
                <DatePicker value={formDate} onChange={setFormDate} className="w-full" />
                <div className="grid grid-cols-2 gap-2">
                  <SearchableSelect
                    options={TIME_START_OPTIONS}
                    value={String(startMin)}
                    onValueChange={(v) => handleStartMinChange(Number(v))}
                    placeholder="From"
                    searchPlaceholder="Search time..."
                    className="h-9"
                    contentClassName="min-w-[140px]"
                    maxResults={300}
                  />
                  <SearchableSelect
                    options={TIME_END_OPTIONS.filter((o) => Number(o.value) > startMin)}
                    value={String(endMin)}
                    onValueChange={(v) => handleEndMinChange(Number(v))}
                    placeholder="To"
                    searchPlaceholder="Search time..."
                    className="h-9"
                    contentClassName="min-w-[140px]"
                    maxResults={300}
                  />
                </div>
              </div>

              <div className="min-w-0 space-y-2 sm:border-l sm:pl-3">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold">Actual Effort</Label>
                  <span
                    className={`text-[11px] font-semibold ${
                      effortExceedsSlot ? "text-destructive" : "text-primary"
                    }`}
                  >
                    Max: {fmtDuration(slotSpan)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-[10px] text-muted-foreground">Hours</Label>
                    <Input
                      type="number"
                      min={0}
                      max={24}
                      value={actualHours}
                      onChange={(e) => {
                        const h = e.target.value;
                        setActualHours(h);
                        syncBreakdownTotal((Number(h) || 0) * 60 + (Number(actualMins) || 0));
                      }}
                      className="h-9"
                    />
                  </div>
                  <div>
                    <Label className="text-[10px] text-muted-foreground">Minutes</Label>
                    <Input
                      type="number"
                      min={0}
                      max={59}
                      value={actualMins}
                      onChange={(e) => {
                        const m = e.target.value;
                        setActualMins(m);
                        syncBreakdownTotal((Number(actualHours) || 0) * 60 + (Number(m) || 0));
                      }}
                      className="h-9"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {[
                    ...(isNonWorkSelected ? [{ label: "0m", mins: 0 }] : []),
                    { label: "5m", mins: 5 },
                    { label: "15m", mins: 15 },
                    { label: "30m", mins: 30 },
                    { label: "1h", mins: 60 },
                    { label: "2h", mins: 120 },
                    { label: "Match Window", mins: Math.max(5, slotSpan) },
                  ].map((p) => {
                    const disabled = p.mins > slotSpan;
                    return (
                      <button
                        key={p.label}
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          setActualFromMinutes(p.mins);
                          syncBreakdownTotal(p.mins);
                        }}
                        className="rounded border bg-background px-1.5 py-0.5 text-[10px] font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
                {isNonWorkSelected && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    Non-work / Break task — actual effort can be 0m (or partial if you worked during the break).
                  </p>
                )}
                {effortExceedsSlot && (
                  <p className="text-[11px] font-medium text-destructive">
                    Actual effort cannot exceed the {fmtDuration(slotSpan)} duration window.
                  </p>
                )}
              </div>
            </div>

            {/* Requested By & Viewers */}
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-1">
                <Label className="flex items-center gap-1 text-xs font-medium">
                  <UserCheck className="h-3.5 w-3.5 text-muted-foreground" /> Requested By (optional)
                </Label>
                <SearchableSelect
                  options={userOptions}
                  value={requestedByUserId}
                  onValueChange={setRequestedByUserId}
                  clearable
                  placeholder="Select requester..."
                  searchPlaceholder="Search users..."
                  emptyText="No users found"
                />
              </div>

              <div className="min-w-0 space-y-1">
                <Label className="flex items-center gap-1 text-xs font-medium">
                  <Eye className="h-3.5 w-3.5 text-muted-foreground" /> Viewers (optional)
                </Label>
                <SearchableSelect
                  options={availableViewerOptions}
                  value={viewerPickerValue}
                  onValueChange={(id) => {
                    if (id && !selectedViewerIds.includes(id)) {
                      setSelectedViewerIds((prev) => [...prev, id]);
                    }
                    setViewerPickerValue("");
                  }}
                  placeholder="Add viewer..."
                  searchPlaceholder="Search users to add..."
                  emptyText="No more users"
                />
              </div>
            </div>
            {selectedViewerIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 -mt-2">
                {selectedViewerIds.map((uid) => {
                  const u = userById.get(uid);
                  return (
                    <Badge key={uid} variant="secondary" className="gap-1 pr-1 text-[11px] font-normal">
                      {u ? `${u.name} (${u.username})` : uid}
                      <button
                        type="button"
                        onClick={() => setSelectedViewerIds((prev) => prev.filter((x) => x !== uid))}
                        className="rounded-full p-0.5 hover:bg-muted-foreground/20"
                        aria-label="Remove viewer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  );
                })}
                <span className="text-[10px] text-muted-foreground">
                  Viewers can view this effort and post comments.
                </span>
              </div>
            )}

            {/* 3-Level Work Classification */}
            {isNonWorkSelected && totalActual === 0 ? (
              <div className="rounded-md border border-dashed bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                Actual effort is <strong>0m</strong> — no work-hour split needed.
              </div>
            ) : (
              <EffortBreakdownEditor
                value={breakdown}
                totalMinutes={totalActual}
                onChange={setBreakdown}
              />
            )}

            {/* Work Note */}
            <div className="space-y-1">
              <Label className="text-xs font-medium">Work Description / Note</Label>
              <Textarea
                rows={3}
                placeholder="Briefly describe the work completed..."
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>

            {/* Close task in the same step (Open / One-time tasks created by you) */}
            {canCloseSelectedTask && (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border bg-muted/20 p-3 text-xs">
                <Checkbox
                  checked={closeTaskAfterSave}
                  onCheckedChange={(v) => setCloseTaskAfterSave(v === true)}
                  className="mt-0.5"
                />
                <span>
                  <span className="block font-semibold text-foreground">
                    Close this task after saving effort
                  </span>
                  <span className="text-muted-foreground">
                    Marks this task as closed so it won&apos;t clutter your active task list. All hours stay saved and you can reopen it anytime from Tasks List.
                  </span>
                </span>
              </label>
            )}

            {/* Compact Optional Extras */}
            {source === "REQUEST" ? (
              <div className="grid gap-2.5 sm:grid-cols-[1fr_auto] sm:items-end">
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Location (optional)</Label>
                  <Input
                    className="h-9"
                    placeholder="e.g. Academic Block, Lab 2"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                  />
                </div>
                <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border px-3 text-xs">
                  <Checkbox checked={inCampus} onCheckedChange={(v) => setInCampus(v === true)} />
                  <span>In Campus</span>
                </label>
              </div>
            ) : !editingEntry ? (
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">
                  Proof PDF (optional, max 1 MB)
                </Label>
                <Input
                  type="file"
                  accept="application/pdf"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </div>
            ) : null}

            {formErr && <p className="text-xs font-medium text-destructive">{formErr}</p>}
          </div>

          <DialogFooter className="flex-wrap justify-between gap-2">
            {editingEntry ? (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => setDeleteTarget(editingEntry)}
              >
                <Trash2 className="mr-1 h-4 w-4" /> Delete
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={saving || effortExceedsSlot || Boolean(breakdownError)}
                onClick={handleSave}
              >
                {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                {editingEntry ? "Save Changes" : "Log Effort"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Remove Effort Entry"
        description={
          deleteTarget
            ? `Remove ${fmtDuration(deleteTarget.actualMinutes)} logged on "${deleteTarget.title}" for ${deleteTarget.date}?`
            : ""
        }
        confirmLabel="Remove"
        destructive
        busy={deleting}
        onConfirm={handleDelete}
      />
    </div>
  );
}

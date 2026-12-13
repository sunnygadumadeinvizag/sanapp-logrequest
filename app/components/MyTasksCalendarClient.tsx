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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { DatePicker } from "./DatePicker";
import {
  Briefcase,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Home,
  ListTodo,
  Loader2,
  MapPin,
  Palmtree,
  Paperclip,
  Pencil,
  Plus,
  Sparkles,
  Sun,
  Ticket,
  Trash2,
} from "lucide-react";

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
};

type DayCalendarResp = {
  date: string;
  entries: EffortEntry[];
  totals: {
    totalMinutes: number;
    requestMinutes: number;
    taskMinutes: number;
    count: number;
  };
  requests: SelectableRequest[];
  tasks: SelectableTask[];
};

const CELL_MIN = 15;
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

const TIME_START_OPTIONS = Array.from({ length: 96 }, (_, i) => {
  const val = i * 15;
  return { value: String(val), label: fmtMin(val) };
});

const TIME_END_OPTIONS = Array.from({ length: 96 }, (_, i) => {
  const val = (i + 1) * 15;
  return { value: String(val), label: val === 1440 ? "24:00" : fmtMin(val) };
});

type PositionedEntry = EffortEntry & {
  col: number;
  cols: number;
  visStart: number;
  visEnd: number;
};

/**
 * Interval-graph column packing so overlapping efforts on the same day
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
  const items: { key: string; label: string; short: string; cls: string }[] = [];
  if (entry.onLeave) {
    items.push({
      key: "leave",
      label: "On Leave",
      short: "Leave",
      cls: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200",
    });
  }
  if (entry.beyondHoursOffice) {
    items.push({
      key: "office",
      label: "Beyond Hrs (Office)",
      short: "Beyond (Office)",
      cls: "border-purple-300 bg-purple-50 text-purple-800 dark:border-purple-700 dark:bg-purple-950/50 dark:text-purple-200",
    });
  }
  if (entry.beyondHoursHome) {
    items.push({
      key: "home",
      label: "Beyond Hrs (Home)",
      short: "Beyond (Home)",
      cls: "border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-200",
    });
  }
  if (entry.onHoliday) {
    items.push({
      key: "holiday",
      label: "On Holiday",
      short: "Holiday",
      cls: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-700 dark:bg-rose-950/50 dark:text-rose-200",
    });
  }
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {items.map((it) => (
        <span
          key={it.key}
          className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none ${it.cls}`}
        >
          {compact ? it.short : it.label}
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
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  // Quick personal task creation inside dialog
  const [quickTaskOpen, setQuickTaskOpen] = useState(false);
  const [quickTaskTitle, setQuickTaskTitle] = useState("");
  const [quickTaskBusy, setQuickTaskBusy] = useState(false);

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
    const focusMin = firstTimed?.startMin !== null && firstTimed?.startMin !== undefined
      ? Math.max(0, firstTimed.startMin - 60)
      : 8 * 60 + 30;
    sc.scrollTop = Math.max(0, (focusMin / 1440) * colHeight - 24);
    didInitialScrollRef.current = true;
  }, [data, colHeight]);

  const setActualFromMinutes = (mins: number) => {
    const safe = Math.max(1, Math.min(1440, mins));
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
      setFile(null);
      setFormErr(null);
      setQuickTaskOpen(false);
      setQuickTaskTitle("");
      setDialogOpen(true);
    },
    [date, data]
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
    setActualFromMinutes(entry.actualMinutes || eMin - sMin);
    setNote(entry.note ?? "");
    setLocation(entry.location ?? "");
    setInCampus(entry.inCampus ?? true);
    setOnLeave(entry.onLeave);
    setBeyondHoursOffice(entry.beyondHoursOffice);
    setBeyondHoursHome(entry.beyondHoursHome);
    setOnHoliday(entry.onHoliday);
    setFile(null);
    setFormErr(null);
    setQuickTaskOpen(false);
    setDialogOpen(true);
  };

  // Drag-to-select on the single-day grid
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
      setQuickTaskOpen(false);
    } finally {
      setQuickTaskBusy(false);
    }
  }

  async function handleSave() {
    setFormErr(null);
    if (!editingEntry && !targetId) {
      setFormErr(source === "TASK" ? "Select a task first" : "Select an assigned request first");
      return;
    }
    if (endMin <= startMin) {
      setFormErr("End time must be after start time");
      return;
    }
    const totalActual = (Number(actualHours) || 0) * 60 + (Number(actualMins) || 0);
    if (!Number.isFinite(totalActual) || totalActual <= 0 || totalActual > 1440) {
      setFormErr("Actual effort must be between 1 minute and 24 hours");
      return;
    }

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
            date: formDate,
            startMin,
            endMin,
            actualMinutes: totalActual,
            note,
            location: editingEntry.source === "REQUEST" ? location : undefined,
            inCampus: editingEntry.source === "REQUEST" ? inCampus : undefined,
            onLeave,
            beyondHoursOffice,
            beyondHoursHome,
            onHoliday,
          }),
        });
      } else if (source === "TASK" && file) {
        const fd = new FormData();
        fd.set("source", "TASK");
        fd.set("targetId", targetId);
        fd.set("date", formDate);
        fd.set("startMin", String(startMin));
        fd.set("endMin", String(endMin));
        fd.set("actualMinutes", String(totalActual));
        fd.set("note", note);
        fd.set("onLeave", String(onLeave));
        fd.set("beyondHoursOffice", String(beyondHoursOffice));
        fd.set("beyondHoursHome", String(beyondHoursHome));
        fd.set("onHoliday", String(onHoliday));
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
            startMin,
            endMin,
            actualMinutes: totalActual,
            note,
            location: source === "REQUEST" ? location : undefined,
            inCampus: source === "REQUEST" ? inCampus : undefined,
            onLeave,
            beyondHoursOffice,
            beyondHoursHome,
            onHoliday,
          }),
        });
      }

      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormErr(
          d?.error === "file_too_large"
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

  const taskOptions = useMemo(
    () =>
      (data?.tasks ?? []).map((t) => ({
        value: t.id,
        label: t.title,
        description: t.recurrenceLabel,
        keywords: `${t.title} ${t.recurrenceLabel}`,
      })),
    [data?.tasks]
  );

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

  const slotSpan = Math.max(0, endMin - startMin);

  return (
    <div className="space-y-4">
      {/* Top Day Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setDate((d) => shiftDate(d, -1))}
            title="Previous day"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant={isToday ? "default" : "outline"}
            size="sm"
            onClick={() => setDate(todayIST())}
          >
            Today
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setDate((d) => shiftDate(d, 1))}
            title="Next day"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <DatePicker value={date} onChange={setDate} aria-label="Jump to date" />
          <div className="ml-1 flex items-center gap-1.5 text-sm font-semibold">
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
          <Button
            type="button"
            size="sm"
            onClick={() => openCreateDialog(540, 600)}
          >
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

      {/* Day Summary Strip */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-lg border bg-card p-3">
          <p className="text-xs text-muted-foreground">Total Effort ({date})</p>
          <p className="mt-0.5 text-xl font-bold text-primary">
            {fmtDuration(data?.totals.totalMinutes ?? 0)}
          </p>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <p className="text-xs text-muted-foreground">Task Effort</p>
          <p className="mt-0.5 text-xl font-bold text-emerald-600 dark:text-emerald-400">
            {fmtDuration(data?.totals.taskMinutes ?? 0)}
          </p>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <p className="text-xs text-muted-foreground">Assigned Request Work</p>
          <p className="mt-0.5 text-xl font-bold text-blue-600 dark:text-blue-400">
            {fmtDuration(data?.totals.requestMinutes ?? 0)}
          </p>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <p className="text-xs text-muted-foreground">Effort Cards & Flags</p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className="text-lg font-bold">{data?.totals.count ?? 0}</span>
            {dayFlags.onLeave && <Badge variant="outline">On Leave</Badge>}
            {dayFlags.onHoliday && <Badge variant="destructive">Holiday</Badge>}
            {dayFlags.beyondOffice && <Badge variant="secondary">Beyond (Office)</Badge>}
            {dayFlags.beyondHome && <Badge variant="secondary">Beyond (Home)</Badge>}
          </div>
        </div>
      </div>

      {/* Unscheduled / All-Day Efforts (e.g. logged from Tasks list without a time slot) */}
      {unscheduled.length > 0 && (
        <div className="rounded-lg border bg-card p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Unscheduled / All-Day Efforts on {date} (click Edit to place on timeline)
          </p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {unscheduled.map((entry) => (
              <div
                key={`${entry.source}-${entry.id}`}
                className="flex flex-col justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50/60 p-2.5 dark:border-emerald-900 dark:bg-emerald-950/30"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-semibold text-emerald-900 dark:text-emerald-100">
                      {entry.title}
                    </span>
                    <Badge variant="default" className="shrink-0 text-[10px]">
                      {fmtDuration(entry.actualMinutes)}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{entry.subtitle}</p>
                  {entry.note && <p className="mt-1 line-clamp-2 text-xs">{entry.note}</p>}
                  <div className="mt-1.5">
                    <ConditionBadges entry={entry} compact />
                  </div>
                </div>
                <div className="flex items-center justify-end gap-1">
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
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        {/* Left: Single-Day Vertical Time Grid */}
        <div className="overflow-hidden rounded-lg border bg-card">
          <div className="flex items-center justify-between border-b bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <span>
              Drag vertically on any time slot to log effort (multiple &amp; overlapping efforts supported)
            </span>
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          </div>

          <div
            ref={scrollerRef}
            className="relative overflow-y-auto select-none"
            style={{ maxHeight: "65vh" }}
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
                          ? "border-border"
                          : isHalf
                            ? "border-border/50"
                            : "border-border/20"
                      }`}
                      style={{ top: i * zoom.cellH }}
                    />
                  );
                })}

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
                    className="pointer-events-none absolute inset-x-1 z-30 rounded-md border-2 border-primary bg-primary/15 p-1.5"
                    style={{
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

                {/* Effort Cards on Timeline */}
                {positioned.map((entry) => {
                  const top = (entry.visStart / 1440) * colHeight;
                  const height = Math.max(
                    30,
                    ((entry.visEnd - entry.visStart) / 1440) * colHeight
                  );
                  const widthPct = 100 / entry.cols;
                  const leftPct = entry.col * widthPct;
                  const isReq = entry.source === "REQUEST";
                  const slotDiff = entry.visEnd - entry.visStart !== entry.actualMinutes;

                  return (
                    <div
                      key={`${entry.source}-${entry.id}`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditDialog(entry);
                      }}
                      className={`group absolute z-10 cursor-pointer overflow-hidden rounded-md border p-1.5 shadow-xs transition-shadow hover:z-20 hover:shadow-md ${
                        isReq
                          ? "border-blue-300 bg-blue-50/95 text-blue-950 dark:border-blue-800 dark:bg-blue-950/85 dark:text-blue-50"
                          : "border-emerald-300 bg-emerald-50/95 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/85 dark:text-emerald-50"
                      }`}
                      style={{
                        top: top + 1,
                        height: height - 2,
                        left: `calc(${leftPct}% + 3px)`,
                        width: `calc(${widthPct}% - 6px)`,
                      }}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <span
                              className={`inline-flex items-center rounded px-1 py-0.2 text-[10px] font-semibold ${
                                isReq
                                  ? "bg-blue-600 text-white"
                                  : "bg-emerald-600 text-white"
                              }`}
                            >
                              {isReq ? `REQ-${entry.requestNumber}` : "TASK"}
                            </span>
                            <span className="truncate text-xs font-semibold">{entry.title}</span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] opacity-85">
                            <span className="font-mono">
                              {fmtMin(entry.visStart)}–{fmtMin(entry.visEnd)}
                            </span>
                            <span className="rounded bg-background/80 px-1 font-semibold">
                              Actual: {fmtDuration(entry.actualMinutes)}
                              {slotDiff ? "*" : ""}
                            </span>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                          <button
                            type="button"
                            className="rounded p-0.5 hover:bg-background/60"
                            title="Edit effort"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditDialog(entry);
                            }}
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            className="rounded p-0.5 text-destructive hover:bg-background/60"
                            title="Delete effort"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeleteTarget(entry);
                            }}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                      {height >= 54 && (
                        <div className="mt-1 space-y-1">
                          <ConditionBadges entry={entry} compact />
                          {entry.note && (
                            <p className="line-clamp-2 text-[10px] opacity-80">{entry.note}</p>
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

        {/* Right: Chronological Day Effort Cards */}
        <div className="flex flex-col rounded-lg border bg-card">
          <div className="flex items-center justify-between border-b px-3 py-2.5">
            <div>
              <h2 className="text-sm font-semibold">Effort Cards ({entries.length})</h2>
              <p className="text-[11px] text-muted-foreground">
                Requests &amp; tasks logged on {date}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => openCreateDialog(540, 600)}
            >
              <Plus className="mr-1 h-3.5 w-3.5" /> Add
            </Button>
          </div>

          <div className="flex-1 space-y-2.5 overflow-y-auto p-3" style={{ maxHeight: "65vh" }}>
            {entries.length === 0 ? (
              <div className="rounded-md border border-dashed p-6 text-center text-xs text-muted-foreground">
                No effort logged on {date} yet. Drag on the timeline or click{" "}
                <strong>Log Effort</strong> to add work.
              </div>
            ) : (
              entries.map((entry) => {
                const isReq = entry.source === "REQUEST";
                return (
                  <div
                    key={`card-${entry.source}-${entry.id}`}
                    className={`rounded-lg border p-3 transition-colors ${
                      isReq
                        ? "border-blue-200 bg-blue-50/40 dark:border-blue-900 dark:bg-blue-950/20"
                        : "border-emerald-200 bg-emerald-50/40 dark:border-emerald-900 dark:bg-emerald-950/20"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant={isReq ? "secondary" : "default"} className="text-[10px]">
                            {isReq ? (
                              <span className="inline-flex items-center gap-1">
                                <Ticket className="h-3 w-3" /> REQ-{entry.requestNumber}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1">
                                <ListTodo className="h-3 w-3" /> Task
                              </span>
                            )}
                          </Badge>
                          <span className="text-xs font-semibold text-primary">
                            {fmtDuration(entry.actualMinutes)}
                          </span>
                          {entry.running && (
                            <Badge variant="destructive" className="text-[10px]">
                              Running
                            </Badge>
                          )}
                        </div>
                        <Link
                          href={isReq ? `/requests/${entry.targetId}` : `/tasks/${entry.targetId}`}
                          className="mt-1 block text-sm font-semibold hover:underline"
                        >
                          {entry.title}
                        </Link>
                        <p className="text-[11px] text-muted-foreground">{entry.subtitle}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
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

                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {entry.startMin !== null && entry.endMin !== null
                          ? `${fmtMin(entry.startMin)} – ${fmtMin(entry.endMin)}`
                          : "No time slot"}
                      </span>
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

                    <div className="mt-2">
                      <ConditionBadges entry={entry} />
                    </div>

                    {entry.note && (
                      <p className="mt-2 whitespace-pre-wrap rounded bg-background/70 p-2 text-xs">
                        {entry.note}
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Log / Edit Effort Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingEntry ? "Edit Effort" : "Log Effort"}</DialogTitle>
            <DialogDescription>
              Record your time slot, actual effort duration, work notes, and day conditions.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            {!editingEntry ? (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant={source === "TASK" ? "default" : "outline"}
                    onClick={() => {
                      setSource("TASK");
                      setTargetId(data?.tasks[0]?.id ?? "");
                    }}
                  >
                    <ListTodo className="mr-1.5 h-4 w-4" /> My Task
                  </Button>
                  <Button
                    type="button"
                    variant={source === "REQUEST" ? "default" : "outline"}
                    onClick={() => {
                      setSource("REQUEST");
                      setTargetId(data?.requests[0]?.id ?? "");
                    }}
                  >
                    <Ticket className="mr-1.5 h-4 w-4" /> Assigned Request
                  </Button>
                </div>

                {source === "TASK" ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label>Task</Label>
                      <button
                        type="button"
                        onClick={() => setQuickTaskOpen((v) => !v)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                      >
                        <Sparkles className="h-3 w-3" />
                        {quickTaskOpen ? "Cancel quick task" : "+ Quick personal task"}
                      </button>
                    </div>
                    {quickTaskOpen ? (
                      <div className="flex gap-2 rounded-md border bg-muted/30 p-2">
                        <Input
                          placeholder="e.g. PhD ERP Development"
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
                    ) : null}
                    <SearchableSelect
                      options={taskOptions}
                      value={targetId}
                      onValueChange={setTargetId}
                      placeholder="Select a task..."
                      searchPlaceholder="Search tasks..."
                      emptyText="No active tasks found — use Quick personal task above"
                    />
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Label>Assigned Log Request</Label>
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
              </>
            ) : (
              <div className="rounded-md border bg-muted/30 p-2.5 text-sm">
                <div className="flex items-center gap-2">
                  <Badge variant={editingEntry.source === "REQUEST" ? "secondary" : "default"}>
                    {editingEntry.source === "REQUEST"
                      ? `REQ-${editingEntry.requestNumber}`
                      : "TASK"}
                  </Badge>
                  <span className="font-semibold">{editingEntry.title}</span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">{editingEntry.subtitle}</p>
              </div>
            )}

            {/* Date + Time Slot */}
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Date</Label>
                <DatePicker value={formDate} onChange={setFormDate} className="w-full" />
              </div>
              <div className="space-y-1">
                <Label>From</Label>
                <Select
                  value={String(startMin)}
                  onValueChange={(v) => {
                    const nextStart = Number(v);
                    setStartMin(nextStart);
                    if (endMin <= nextStart) {
                      const nextEnd = Math.min(1440, nextStart + 15);
                      setEndMin(nextEnd);
                    }
                  }}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIME_START_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>To</Label>
                <Select
                  value={String(endMin)}
                  onValueChange={(v) => setEndMin(Number(v))}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIME_END_OPTIONS.filter((o) => Number(o.value) > startMin).map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Actual Effort Duration */}
            <div className="space-y-1.5 rounded-md border bg-muted/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="text-xs font-semibold">
                  Actual Effort Duration (Slot span: {fmtDuration(slotSpan)})
                </Label>
                <div className="flex flex-wrap gap-1">
                  {[
                    { label: "15m", mins: 15 },
                    { label: "30m", mins: 30 },
                    { label: "1h", mins: 60 },
                    { label: "2h", mins: 120 },
                    { label: "Match Slot", mins: Math.max(15, slotSpan) },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setActualFromMinutes(p.mins)}
                      className="rounded border bg-background px-1.5 py-0.5 text-[11px] hover:bg-muted"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-[11px] text-muted-foreground">Hours</Label>
                  <Input
                    type="number"
                    min={0}
                    max={24}
                    value={actualHours}
                    onChange={(e) => setActualHours(e.target.value)}
                  />
                </div>
                <div>
                  <Label className="text-[11px] text-muted-foreground">Minutes</Label>
                  <Input
                    type="number"
                    min={0}
                    max={59}
                    value={actualMins}
                    onChange={(e) => setActualMins(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {/* 4 Work Condition Checkboxes */}
            <div className="space-y-2 rounded-md border p-3">
              <Label className="text-xs font-semibold">Work Conditions</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center gap-2 text-xs">
                  <Checkbox checked={onLeave} onCheckedChange={(v) => setOnLeave(v === true)} />
                  <Palmtree className="h-3.5 w-3.5 text-amber-600" />
                  <span>On Leave</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-xs">
                  <Checkbox checked={onHoliday} onCheckedChange={(v) => setOnHoliday(v === true)} />
                  <Sun className="h-3.5 w-3.5 text-rose-600" />
                  <span>On Holiday</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-xs">
                  <Checkbox
                    checked={beyondHoursOffice}
                    onCheckedChange={(v) => setBeyondHoursOffice(v === true)}
                  />
                  <Briefcase className="h-3.5 w-3.5 text-purple-600" />
                  <span>Beyond Work Hours (In Office)</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-xs">
                  <Checkbox
                    checked={beyondHoursHome}
                    onCheckedChange={(v) => setBeyondHoursHome(v === true)}
                  />
                  <Home className="h-3.5 w-3.5 text-indigo-600" />
                  <span>Beyond Work Hours (From Home)</span>
                </label>
              </div>
            </div>

            {/* Request-specific Location / Campus */}
            {source === "REQUEST" && (
              <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                <div className="space-y-1">
                  <Label>Location (optional)</Label>
                  <Input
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
            )}

            {/* Work Note */}
            <div className="space-y-1">
              <Label>Work Description / Note</Label>
              <Textarea
                rows={3}
                placeholder="What did you work on?"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>

            {/* Optional PDF for new Task effort */}
            {!editingEntry && source === "TASK" && (
              <div className="space-y-1">
                <Label className="text-xs">Proof PDF (optional, max 1 MB)</Label>
                <Input
                  type="file"
                  accept="application/pdf"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </div>
            )}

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
              <Button type="button" disabled={saving} onClick={handleSave}>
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

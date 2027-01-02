"use client";

import { useEffect, useMemo, useState } from "react";
import { apiPath } from "sanapp-common-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
  breakdownFromSegments,
  defaultEffortBreakdown,
  legacyFlagsFromBreakdown,
  normalizeEffortBreakdown,
  validateEffortBreakdown,
  type EffortBreakdown,
} from "@/lib/effort-breakdown";
import { Eye, ListTodo, Loader2, Paperclip, Pencil, UserCheck, X } from "lucide-react";

export type QuickLogEffortTask = {
  id: string;
  title: string;
  recurrence: string;
  excludeFromWorkHours?: boolean;
  isEvent?: boolean;
  active?: boolean;
  isCreator?: boolean;
};

export type QuickEditEffortEntry = {
  id: string;
  source: "REQUEST" | "TASK";
  refId: string;
  title: string;
  date: string;
  startMin?: number | null;
  endMin?: number | null;
  minutes: number;
  note: string | null;
  isEvent?: boolean;
  excludeFromWorkHours?: boolean;
  effortBreakdown?: EffortBreakdown;
};

export type QuickLogEffortUser = {
  id: string;
  username: string;
  name: string;
};

const REC_LABELS: Record<string, string> = {
  OPEN: "Open / User story",
  ONE_TIME: "One-time",
  DAILY: "Daily",
  WEEKLY: "Weekly",
  MONTHLY: "Monthly",
  QUARTERLY: "Quarterly",
  HALF_YEARLY: "Half-yearly",
  YEARLY: "Yearly",
};

function todayIST(): string {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function nowSlotIST(): { startMin: number; endMin: number } {
  const t = new Date(Date.now() + 5.5 * 3600 * 1000);
  const mins = t.getUTCHours() * 60 + t.getUTCMinutes();
  const rounded = Math.floor(mins / 15) * 15;
  const start = Math.max(0, Math.min(1425, rounded >= 60 ? rounded - 60 : 9 * 60));
  const end = Math.min(1440, start + 60);
  return { startMin: start, endMin: end };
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

/**
 * Shared "Log / Edit Effort" modal — identical experience to the Calendar View dialog.
 * Posts to POST /api/tasks/day-calendar (create) or PATCH /api/tasks/day-calendar (edit).
 */
export function QuickLogEffortDialog({
  open,
  onOpenChange,
  task,
  editingEntry = null,
  users,
  onBehalfOf = null,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: QuickLogEffortTask | null;
  editingEntry?: QuickEditEffortEntry | null;
  users: QuickLogEffortUser[];
  onBehalfOf?: QuickLogEffortUser | null;
  onSaved?: () => void | Promise<void>;
}) {
  const [formDate, setFormDate] = useState(todayIST());
  const [startMin, setStartMin] = useState(9 * 60);
  const [endMin, setEndMin] = useState(10 * 60);
  const [eventTimeStr, setEventTimeStr] = useState("");
  const [actualHours, setActualHours] = useState("1");
  const [actualMins, setActualMins] = useState("0");
  const [breakdown, setBreakdown] = useState<EffortBreakdown>(() =>
    defaultEffortBreakdown(9 * 60, 10 * 60, 60)
  );
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [requestedByUserId, setRequestedByUserId] = useState("");
  const [selectedViewerIds, setSelectedViewerIds] = useState<string[]>([]);
  const [viewerPickerValue, setViewerPickerValue] = useState("");
  const [closeTaskAfterSave, setCloseTaskAfterSave] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [editTargetId, setEditTargetId] = useState("");
  const [reassignTasks, setReassignTasks] = useState<
    {
      id: string;
      title: string;
      recurrenceLabel: string;
      isEvent?: boolean;
      excludeFromWorkHours?: boolean;
      parentTaskTitle?: string | null;
    }[]
  >([]);

  useEffect(() => {
    if (!open || !editingEntry || editingEntry.source !== "TASK") {
      setReassignTasks([]);
      return;
    }
    let cancelled = false;
    fetch(apiPath(`/api/tasks/day-calendar?date=${editingEntry.date || todayIST()}`), {
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && Array.isArray(d?.tasks)) setReassignTasks(d.tasks);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, editingEntry]);

  useEffect(() => {
    if (!open || (!task && !editingEntry)) return;
    if (editingEntry) {
      const slot = nowSlotIST();
      const sMin = editingEntry.startMin ?? slot.startMin;
      const eMin = editingEntry.isEvent
        ? sMin
        : editingEntry.endMin != null && editingEntry.endMin > sMin
          ? editingEntry.endMin
          : Math.min(1440, sMin + Math.max(5, editingEntry.minutes || 60));
      setEditTargetId(editingEntry.refId);
      setFormDate(editingEntry.date || todayIST());
      setStartMin(sMin);
      setEndMin(eMin);
      setEventTimeStr(
        editingEntry.isEvent && editingEntry.startMin != null ? String(editingEntry.startMin) : ""
      );
      setActualHours(String(Math.floor((editingEntry.minutes || 0) / 60)));
      setActualMins(String((editingEntry.minutes || 0) % 60));
      setBreakdown(
        normalizeEffortBreakdown(
          editingEntry.effortBreakdown,
          {},
          editingEntry.minutes || 0,
          sMin,
          eMin
        )
      );
      setNote(editingEntry.note ?? "");
      setFile(null);
      setRequestedByUserId("");
      setSelectedViewerIds([]);
      setViewerPickerValue("");
      setCloseTaskAfterSave(false);
      setFormErr(null);
      return;
    }
    if (!task) return;
    const slot = nowSlotIST();
    const span = slot.endMin - slot.startMin;
    const isNonWork = Boolean(task.excludeFromWorkHours);
    setFormDate(todayIST());
    setStartMin(slot.startMin);
    setEndMin(slot.endMin);
    setEventTimeStr("");
    if (isNonWork) {
      setActualHours("0");
      setActualMins("0");
      setBreakdown(defaultEffortBreakdown(slot.startMin, slot.endMin, 0));
    } else {
      setActualHours(String(Math.floor(span / 60)));
      setActualMins(String(span % 60));
      setBreakdown(defaultEffortBreakdown(slot.startMin, slot.endMin, span));
    }
    setNote("");
    setFile(null);
    setRequestedByUserId("");
    setSelectedViewerIds([]);
    setViewerPickerValue("");
    setCloseTaskAfterSave(false);
    setFormErr(null);
  }, [open, task, editingEntry]);

  const userOptions = useMemo(
    () =>
      users.map((u) => ({
        value: u.id,
        label: u.name,
        description: `@${u.username}`,
        keywords: `${u.name} ${u.username}`,
      })),
    [users]
  );

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const availableViewerOptions = useMemo(
    () => userOptions.filter((o) => !selectedViewerIds.includes(o.value)),
    [userOptions, selectedViewerIds]
  );

  const isEditing = Boolean(editingEntry);
  const pickedReassignTask =
    isEditing && editingEntry?.source === "TASK"
      ? reassignTasks.find((t) => t.id === editTargetId)
      : undefined;
  const isEventTask = Boolean(
    editingEntry
      ? pickedReassignTask && editTargetId !== editingEntry.refId
        ? pickedReassignTask.isEvent
        : editingEntry.isEvent
      : task?.isEvent
  );
  const slotSpan = Math.max(5, endMin - startMin);
  const totalActual = isEventTask
    ? 0
    : Math.max(0, (Number(actualHours) || 0) * 60 + (Number(actualMins) || 0));
  const isNonWorkSelected = Boolean(
    editingEntry
      ? pickedReassignTask && editTargetId !== editingEntry.refId
        ? pickedReassignTask.excludeFromWorkHours
        : editingEntry.excludeFromWorkHours
      : task?.excludeFromWorkHours
  );
  const reassignTaskOptions = useMemo(() => {
    if (!editingEntry || editingEntry.source !== "TASK") return [];
    const opts = reassignTasks.map((t) => ({
      value: t.id,
      label: t.parentTaskTitle ? `${t.parentTaskTitle} › ${t.title}` : t.title,
      description: t.parentTaskTitle ? `Sub-task · ${t.recurrenceLabel}` : t.recurrenceLabel,
      keywords: `${t.title} ${t.parentTaskTitle ?? ""} ${t.recurrenceLabel}`,
    }));
    if (!opts.some((o) => o.value === editingEntry.refId)) {
      opts.unshift({
        value: editingEntry.refId,
        label: editingEntry.title,
        description: "Current task",
        keywords: editingEntry.title,
      });
    }
    return opts;
  }, [editingEntry, reassignTasks]);
  const effortExceedsSlot = !isEventTask && totalActual > slotSpan;
  const canCloseSelectedTask = Boolean(
    !isEditing &&
      task &&
      !onBehalfOf &&
      task.active !== false &&
      task.isCreator !== false &&
      (task.recurrence === "OPEN" || task.recurrence === "ONE_TIME")
  );

  const setActualFromMinutes = (mins: number) => {
    const safe = Math.max(0, Math.min(1440, mins));
    setActualHours(String(Math.floor(safe / 60)));
    setActualMins(String(safe % 60));
  };

  const syncBreakdownTotal = (nextMinutes: number, sMin = startMin, eMin = endMin, slotChanged = false) => {
    setBreakdown((prev) => {
      const safe = Math.max(0, Math.round(nextMinutes || 0));
      const segs = prev.segments ?? [];
      if (segs.length === 0) {
        return defaultEffortBreakdown(sMin, eMin, safe);
      }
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
          const scaled = Math.round((Math.max(0, s.minutes || 0) / oldSum) * safe);
          assigned += scaled;
          return { ...s, minutes: scaled };
        })
      );
    });
  };

  const handleStartMinChange = (nextStart: number) => {
    setStartMin(nextStart);
    const nextEnd = endMin <= nextStart ? Math.min(1440, nextStart + 5) : endMin;
    if (nextEnd !== endMin) setEndMin(nextEnd);
    const span = Math.max(5, nextEnd - nextStart);
    if (totalActual > span) {
      setActualFromMinutes(span);
      syncBreakdownTotal(span, nextStart, nextEnd, true);
    } else {
      syncBreakdownTotal(totalActual, nextStart, nextEnd, true);
    }
  };

  const handleEndMinChange = (nextEnd: number) => {
    const safeEnd = Math.max(startMin + 5, nextEnd);
    setEndMin(safeEnd);
    const span = Math.max(5, safeEnd - startMin);
    if (totalActual > span) {
      setActualFromMinutes(span);
      syncBreakdownTotal(span, startMin, safeEnd, true);
    } else {
      syncBreakdownTotal(totalActual, startMin, safeEnd, true);
    }
  };

  async function handleSave() {
    if (!task && !editingEntry) return;
    setFormErr(null);

    if (!isEventTask) {
      if (endMin <= startMin) {
        setFormErr("End time must be after start time.");
        return;
      }
      if (totalActual > slotSpan) {
        setFormErr(
          `Actual effort (${fmtDuration(totalActual)}) cannot exceed the selected time window (${fmtDuration(slotSpan)}).`
        );
        return;
      }
      if (totalActual < 1 && !isNonWorkSelected) {
        setFormErr("Enter at least 1 minute of actual effort.");
        return;
      }
      if (totalActual > 0) {
        const breakdownError = validateEffortBreakdown(breakdown, totalActual);
        if (breakdownError) {
          setFormErr(breakdownError);
          return;
        }
      }
    }

    const eventMin = isEventTask && eventTimeStr !== "" ? Number(eventTimeStr) : null;
    const submitStartMin = isEventTask ? eventMin : startMin;
    const submitEndMin = isEventTask ? eventMin : endMin;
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
            targetId:
              editingEntry.source === "TASK" && editTargetId
                ? editTargetId
                : editingEntry.refId,
            date: formDate,
            isEvent: isEventTask,
            startMin: submitStartMin,
            endMin: submitEndMin,
            actualMinutes: totalActual,
            note,
            effortBreakdown: isEventTask ? undefined : breakdown,
          }),
        });
      } else if (file && task) {
        const fd = new FormData();
        fd.set("source", "TASK");
        fd.set("targetId", task.id);
        fd.set("date", formDate);
        if (isEventTask) fd.set("isEvent", "true");
        if (submitStartMin !== null) fd.set("startMin", String(submitStartMin));
        if (submitEndMin !== null) fd.set("endMin", String(submitEndMin));
        fd.set("actualMinutes", String(totalActual));
        fd.set("note", note);
        fd.set("onLeave", String(derived.onLeave));
        fd.set("beyondHoursOffice", String(derived.beyondHoursOffice));
        fd.set("beyondHoursHome", String(derived.beyondHoursHome));
        fd.set("onHoliday", String(derived.onHoliday));
        if (!isEventTask) fd.set("effortBreakdown", JSON.stringify(breakdown));
        if (requestedByUserId) fd.set("requestedByUserId", requestedByUserId);
        if (onBehalfOf?.id) fd.set("onBehalfOfUserId", onBehalfOf.id);
        if (selectedViewerIds.length > 0) fd.set("viewerIds", JSON.stringify(selectedViewerIds));
        if (canCloseSelectedTask && closeTaskAfterSave) fd.set("closeTask", "true");
        fd.set("file", file);
        res = await fetch(apiPath("/api/tasks/day-calendar"), { method: "POST", body: fd });
      } else if (task) {
        res = await fetch(apiPath("/api/tasks/day-calendar"), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            source: "TASK",
            targetId: task.id,
            date: formDate,
            isEvent: isEventTask,
            startMin: submitStartMin,
            endMin: submitEndMin,
            actualMinutes: totalActual,
            note,
            onLeave: derived.onLeave,
            beyondHoursOffice: derived.beyondHoursOffice,
            beyondHoursHome: derived.beyondHoursHome,
            onHoliday: derived.onHoliday,
            effortBreakdown: isEventTask ? undefined : breakdown,
            requestedByUserId: requestedByUserId || null,
            onBehalfOfUserId: onBehalfOf?.id ?? null,
            viewerIds: selectedViewerIds,
            closeTask: canCloseSelectedTask && closeTaskAfterSave,
          }),
        });
      } else {
        return;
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

      onOpenChange(false);
      await onSaved?.();
    } catch {
      setFormErr("Network error while saving effort.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-3xl max-h-[92vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isEditing ? (
              <Pencil className={`h-5 w-5 ${isEventTask ? "text-violet-600" : "text-emerald-600"}`} />
            ) : (
              <ListTodo className={`h-5 w-5 ${isEventTask ? "text-violet-600" : "text-emerald-600"}`} />
            )}
            {isEditing
              ? isEventTask
                ? "Edit Event"
                : "Edit Effort"
              : isEventTask
                ? "Log Event"
                : "Log Effort"}
          </DialogTitle>
          <DialogDescription>
            {isEventTask
              ? "Record this event with a date and optional single clock time — no duration required."
              : "Set the time window (duration) and actual effort spent. Effort cannot exceed the selected duration."}
          </DialogDescription>
        </DialogHeader>

        {(task || editingEntry) && (
          <div className="space-y-4">
            {formErr && (
              <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700">
                {formErr}
              </div>
            )}

            {!isEditing && onBehalfOf && (
              <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                Logging effort <strong>on behalf of {onBehalfOf.name}</strong> (@{onBehalfOf.username}) — hours will be credited to their effort log.
              </div>
            )}

            {/* Selected task pill */}
            <div
              className={`space-y-2 rounded-md border border-l-4 bg-muted/20 p-2.5 text-sm ${
                isEventTask ? "border-l-violet-500" : "border-l-emerald-500"
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                {isEventTask ? (
                  <Badge variant="secondary" className="border-violet-200 bg-violet-50 text-violet-800">
                    Event
                  </Badge>
                ) : editingEntry?.source === "REQUEST" ? (
                  <Badge variant="outline">Request</Badge>
                ) : null}
                {task?.recurrence && (
                  <Badge variant="outline">{REC_LABELS[task.recurrence] ?? task.recurrence}</Badge>
                )}
                <span className="font-medium break-words">
                  {isEditing && editingEntry?.source === "TASK"
                    ? reassignTaskOptions.find((o) => o.value === editTargetId)?.label ??
                      editingEntry.title
                    : editingEntry
                      ? editingEntry.title
                      : task?.title}
                </span>
              </div>
              {isEditing && editingEntry?.source === "TASK" && (
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Task (change if logged under wrong task)
                  </Label>
                  <SearchableSelect
                    options={reassignTaskOptions}
                    value={editTargetId}
                    onValueChange={setEditTargetId}
                    placeholder="Select task..."
                    searchPlaceholder="Search tasks..."
                    className="h-9 bg-background"
                    maxResults={300}
                  />
                  {editTargetId && editTargetId !== editingEntry.refId && (
                    <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                      This effort entry will be moved to the newly selected task when you save.
                    </p>
                  )}
                </div>
              )}
            </div>

            {isEventTask ? (
              <div className="grid min-w-0 gap-3 rounded-lg border border-violet-200/70 bg-violet-50/40 p-3 sm:grid-cols-2 dark:border-violet-900 dark:bg-violet-950/20">
                <div className="min-w-0 space-y-1.5">
                  <Label className="text-xs font-semibold">Event Date</Label>
                  <DatePicker value={formDate} onChange={setFormDate} className="w-full" />
                </div>
                <div className="min-w-0 space-y-1.5">
                  <Label className="text-xs font-semibold">Event Time (optional)</Label>
                  <SearchableSelect
                    options={[
                      { value: "", label: "All day (no specific time)" },
                      ...TIME_START_OPTIONS,
                    ]}
                    value={eventTimeStr}
                    onValueChange={setEventTimeStr}
                    placeholder="All day (no specific time)"
                    searchPlaceholder="Search time..."
                    className="h-9"
                    maxResults={300}
                  />
                </div>
              </div>
            ) : (
            /* Side-by-side Duration (Time Window) vs Actual Effort */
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
            )}

            {/* Requested By & Viewers */}
            {!isEditing && users.length > 0 && (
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
            )}
            {!isEditing && selectedViewerIds.length > 0 && (
              <div className="-mt-2 flex flex-wrap items-center gap-1.5">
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
            {isEventTask ? null : isNonWorkSelected && totalActual === 0 ? (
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

            {/* Close task in the same step */}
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

            {/* Optional PDF Attachment */}
            {!isEditing && (
            <div className="space-y-1.5 rounded-lg border border-dashed p-3">
              <Label htmlFor="quick-effort-pdf" className="flex items-center gap-1.5 text-xs font-medium">
                <Paperclip className="h-3.5 w-3.5 text-muted-foreground" /> Attachment (optional PDF — max 1 MB)
              </Label>
              <Input
                id="quick-effort-pdf"
                type="file"
                accept="application/pdf,.pdf"
                className="h-9 text-xs"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  if (f && f.size > 1024 * 1024) {
                    setFormErr("PDF must be 1 MB or smaller.");
                    e.target.value = "";
                    setFile(null);
                    return;
                  }
                  setFile(f);
                }}
              />
              {file && (
                <p className="text-[11px] text-muted-foreground">
                  Selected: {file.name} ({Math.round(file.size / 1024)} KB)
                </p>
              )}
            </div>
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" onClick={handleSave} disabled={saving || effortExceedsSlot}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {isEditing
              ? isEventTask
                ? "Update Event"
                : "Update Effort"
              : isEventTask
                ? "Save Event"
                : "Save Effort"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

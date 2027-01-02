import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sessionUser, fmtRequestNumber } from "@/lib/requests";
import { notifyEffortLogged, resolveEffortAudience } from "@/lib/effort-notify";
import {
  defaultEffortBreakdown,
  legacyFlagsFromBreakdown,
  normalizeEffortBreakdown,
  validateEffortBreakdown,
  type EffortBreakdown,
} from "@/lib/effort-breakdown";
import {
  ALLOWED_TASK_PDF,
  MAX_PDF_BYTES,
  canLogOnTask,
  isDueEligibleTask,
  isScheduledDay,
  istDateFromString,
  istDateKey,
  logTaskEvent,
  periodKeyFor,
  recurrenceLabel,
  resolveLogActorForTask,
  type TaskSchedule,
} from "@/lib/tasks";

export const dynamic = "force-dynamic";

function clampInt(val: unknown, min: number, max: number): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function asBool(val: unknown, fallback = false): boolean {
  if (typeof val === "boolean") return val;
  if (val === "true" || val === "1") return true;
  if (val === "false" || val === "0") return false;
  return fallback;
}

function parseViewerIds(val: unknown, excludeUserId?: string): string[] {
  let raw: string[] = [];
  if (Array.isArray(val)) {
    raw = val.map((v) => String(v).trim()).filter(Boolean);
  } else if (typeof val === "string" && val.trim()) {
    const trimmed = val.trim();
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) raw = parsed.map((v) => String(v).trim()).filter(Boolean);
      } catch {
        raw = [];
      }
    } else {
      raw = trimmed.split(",").map((s) => s.trim()).filter(Boolean);
    }
  }
  const unique = [...new Set(raw)];
  return excludeUserId ? unique.filter((id) => id !== excludeUserId) : unique;
}

function dayUtcBounds(dateKey: string): { dayStartUtc: Date; dayEndUtc: Date } | null {
  const dayStartUtc = istDateFromString(dateKey);
  if (!dayStartUtc) return null;
  const dayEndUtc = new Date(dayStartUtc.getTime() + 86400000 - 1);
  return { dayStartUtc, dayEndUtc };
}

function slotMinutesForDay(
  startedAt: Date,
  endedAt: Date | null,
  dayStartUtc: Date
): { startMin: number; endMin: number } {
  const dayMs = dayStartUtc.getTime();
  const effectiveEnd = endedAt ?? new Date();
  const rawStart = Math.floor((startedAt.getTime() - dayMs) / 60000);
  const rawEnd = Math.ceil((effectiveEnd.getTime() - dayMs) / 60000);
  const startMin = Math.max(0, Math.min(1425, rawStart));
  const endMin = Math.max(Math.min(1440, startMin + 1), Math.min(1440, rawEnd));
  return { startMin, endMin };
}

/**
 * GET /api/tasks/day-calendar?date=YYYY-MM-DD
 * Returns all effort cards for the logged-in user on that single IST day
 * (both Request WorkLogs and Task logs), selectable Requests/Tasks, and users.
 */
export async function GET(request: NextRequest) {
  const me = await sessionUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const url = new URL(request.url);
  const date = url.searchParams.get("date") || istDateKey();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "bad_date" }, { status: 400 });
  }
  const bounds = dayUtcBounds(date);
  if (!bounds) {
    return NextResponse.json({ error: "bad_date" }, { status: 400 });
  }
  const { dayStartUtc, dayEndUtc } = bounds;

  const [workLogs, taskLogs, assignedRequests, myTasks, users] = await Promise.all([
    prisma.workLog.findMany({
      where: {
        pocId: me.id,
        OR: [
          { endedAt: { gte: dayStartUtc, lte: dayEndUtc } },
          { startedAt: { gte: dayStartUtc, lte: dayEndUtc } },
          { AND: [{ startedAt: { lte: dayStartUtc } }, { endedAt: { gte: dayEndUtc } }] },
        ],
      },
      orderBy: { startedAt: "asc" },
      include: {
        request: {
          select: {
            id: true,
            number: true,
            title: true,
            status: true,
            category: { select: { name: true } },
          },
        },
        requestedByUser: { select: { id: true, username: true, name: true } },
        viewers: { include: { user: { select: { id: true, username: true, name: true } } } },
        _count: { select: { comments: true } },
      },
    }),
    prisma.recurringTaskLog.findMany({
      where: {
        userId: me.id,
        AND: [
          {
            OR: [
              { logDate: { gte: dayStartUtc, lte: dayEndUtc } },
              { AND: [{ logDate: null }, { periodKey: { startsWith: date } }] },
            ],
          },
          {
            OR: [
              { status: "COMPLETED" },
              { minutes: { gt: 0 } },
              { startMin: { not: null } },
              { task: { isEvent: true } },
            ],
          },
        ],
      },
      orderBy: [{ startMin: "asc" }, { createdAt: "asc" }],
      include: {
        task: {
          select: {
            id: true,
            title: true,
            userId: true,
            active: true,
            recurrence: true,
            excludeFromWorkHours: true,
            isEvent: true,
            parentTaskId: true,
            parentTask: { select: { id: true, title: true } },
          },
        },
        attachments: { select: { id: true, name: true, size: true } },
        requestedByUser: { select: { id: true, username: true, name: true } },
        viewers: { include: { user: { select: { id: true, username: true, name: true } } } },
        _count: { select: { comments: true } },
      },
    }),
    prisma.request.findMany({
      where: {
        status: { not: "CANCELLED" },
        OR: [
          { assignedPocId: me.id },
          { workers: { some: { userId: me.id } } },
        ],
      },
      orderBy: { updatedAt: "desc" },
      take: 200,
      select: {
        id: true,
        number: true,
        title: true,
        status: true,
        category: { select: { name: true } },
      },
    }),
    prisma.recurringTask.findMany({
      where: {
        active: true,
        OR: [{ userId: me.id }, { assignees: { some: { userId: me.id } } }],
      },
      orderBy: { updatedAt: "desc" },
      take: 200,
      select: {
        id: true,
        title: true,
        userId: true,
        recurrence: true,
        weekday: true,
        dayOfMonth: true,
        monthOfYear: true,
        anchorMonth: true,
        specificDate: true,
        excludeFromWorkHours: true,
        isEvent: true,
        parentTaskId: true,
        parentTask: { select: { id: true, title: true } },
      },
    }),
    prisma.appUser.findMany({
      orderBy: { name: "asc" },
      select: { id: true, username: true, name: true, primaryRole: true },
    }),
  ]);

  const now = new Date();
  const entries = [
    ...workLogs.map((w) => {
      const { startMin, endMin } = slotMinutesForDay(w.startedAt, w.endedAt, dayStartUtc);
      const actualMinutes =
        w.endedAt != null
          ? w.minutes
          : Math.max(1, Math.floor((now.getTime() - w.startedAt.getTime()) / 60000));
      return {
        id: w.id,
        source: "REQUEST" as const,
        targetId: w.requestId,
        title: w.request.title,
        subtitle: `${fmtRequestNumber(w.request.number)} · ${w.request.category.name}`,
        requestNumber: w.request.number,
        status: w.request.status,
        date,
        startMin,
        endMin,
        actualMinutes,
        note: w.note,
        location: w.location,
        inCampus: w.inCampus,
        onLeave: w.onLeave,
        beyondHoursOffice: w.beyondHoursOffice,
        beyondHoursHome: w.beyondHoursHome,
        onHoliday: w.onHoliday,
        effortBreakdown: normalizeEffortBreakdown(
          w.effortBreakdown,
          w,
          actualMinutes,
          startMin,
          endMin
        ),
        excludeFromWorkHours: false,
        requestedByUser: w.requestedByUser,
        viewers: w.viewers.map((v) => v.user),
        commentCount: w._count.comments,
        running: w.endedAt === null,
      };
    }),
    ...taskLogs.map((l) => ({
      id: l.id,
      source: "TASK" as const,
      targetId: l.taskId,
      title: l.task.title,
      subtitle: l.task.parentTask
        ? `${l.task.parentTask.title} · ${recurrenceLabel(l.task.recurrence)}`
        : recurrenceLabel(l.task.recurrence),
      parentTaskId: l.task.parentTaskId ?? null,
      parentTaskTitle: l.task.parentTask?.title ?? null,
      status: l.status,
      date,
      startMin: l.startMin,
      endMin: l.endMin,
      actualMinutes: l.minutes,
      note: l.note,
      onLeave: l.onLeave,
      beyondHoursOffice: l.beyondHoursOffice,
      beyondHoursHome: l.beyondHoursHome,
      onHoliday: l.onHoliday,
      effortBreakdown: normalizeEffortBreakdown(
        l.effortBreakdown,
        l,
        l.minutes,
        l.startMin,
        l.endMin
      ),
      excludeFromWorkHours: l.task.excludeFromWorkHours,
      isEvent: l.task.isEvent,
      taskRecurrence: l.task.recurrence,
      taskIsCreator: l.task.userId === me.id,
      taskActive: l.task.active,
      requestedByUser: l.requestedByUser,
      viewers: l.viewers.map((v) => v.user),
      commentCount: l._count.comments,
      periodKey: l.periodKey,
      attachments: l.attachments,
      running: false,
    })),
  ].sort((a, b) => {
    const aStart = a.startMin ?? 9999;
    const bStart = b.startMin ?? 9999;
    if (aStart !== bStart) return aStart - bStart;
    return a.title.localeCompare(b.title);
  });

  const requestMinutes = entries
    .filter((e) => e.source === "REQUEST")
    .reduce((sum, e) => sum + e.actualMinutes, 0);
  const taskMinutes = entries
    .filter((e) => e.source === "TASK" && !e.excludeFromWorkHours)
    .reduce((sum, e) => sum + e.actualMinutes, 0);
  const nonWorkMinutes = entries
    .filter((e) => e.source === "TASK" && e.excludeFromWorkHours)
    .reduce((sum, e) => sum + e.actualMinutes, 0);

  // Build due & daily tasks visible directly on the calendar view
  const dueEligibleTasks = myTasks.filter((t) => isDueEligibleTask(t));
  const dueTaskIds = dueEligibleTasks.map((t) => t.id);
  const periodKeyByTaskId = new Map<string, string>();
  for (const t of dueEligibleTasks) {
    periodKeyByTaskId.set(
      t.id,
      periodKeyFor(
        {
          recurrence: t.recurrence,
          weekday: t.weekday,
          dayOfMonth: t.dayOfMonth,
          monthOfYear: t.monthOfYear,
          anchorMonth: t.anchorMonth,
          specificDate: t.specificDate,
        },
        dayStartUtc
      )
    );
  }
  const relevantPeriodKeys = [...new Set(periodKeyByTaskId.values())];
  const duePeriodLogs =
    dueTaskIds.length > 0 && relevantPeriodKeys.length > 0
      ? await prisma.recurringTaskLog.findMany({
          where: {
            userId: me.id,
            taskId: { in: dueTaskIds },
            periodKey: { in: relevantPeriodKeys },
          },
          select: { taskId: true, periodKey: true, status: true, minutes: true },
        })
      : [];

  const dueTasks = dueEligibleTasks
    .flatMap((t) => {
      const schedule: TaskSchedule = {
        recurrence: t.recurrence,
        weekday: t.weekday,
        dayOfMonth: t.dayOfMonth,
        monthOfYear: t.monthOfYear,
        anchorMonth: t.anchorMonth,
        specificDate: t.specificDate,
      };
      const pKey = periodKeyByTaskId.get(t.id)!;
      const scheduledToday = isScheduledDay(schedule, dayStartUtc);
      const periodRows = duePeriodLogs.filter((l) => l.taskId === t.id && l.periodKey === pKey);
      const dateCompletedRows = taskLogs.filter(
        (l) => l.taskId === t.id && (l.status === "COMPLETED" || l.minutes > 0)
      );
      if (
        !scheduledToday &&
        !periodRows.some((l) => l.status === "PENDING" || l.status === "MISSED")
      ) {
        return [];
      }
      const isDailyOrOneTime = t.recurrence === "DAILY" || t.recurrence === "ONE_TIME";
      const doneForDate =
        dateCompletedRows.length > 0 ||
        (!isDailyOrOneTime && periodRows.some((l) => l.status === "COMPLETED"));
      const loggedMinutes =
        dateCompletedRows.length > 0
          ? dateCompletedRows.reduce((s, l) => s + l.minutes, 0)
          : !isDailyOrOneTime
            ? periodRows
                .filter((l) => l.status === "COMPLETED")
                .reduce((s, l) => s + l.minutes, 0)
            : 0;
      const hasMissed = periodRows.some((l) => l.status === "MISSED");
      const status: "DONE" | "MISSED" | "PENDING" = doneForDate
        ? "DONE"
        : hasMissed
          ? "MISSED"
          : "PENDING";
      return [
        {
          id: t.id,
          title: t.title,
          parentTaskTitle: t.parentTask?.title ?? null,
          recurrence: t.recurrence,
          recurrenceLabel: recurrenceLabel(t.recurrence),
          isEvent: Boolean(t.isEvent),
          excludeFromWorkHours: Boolean(t.excludeFromWorkHours),
          doneForDate,
          loggedMinutes,
          status,
        },
      ];
    })
    .sort((a, b) => {
      if (a.doneForDate !== b.doneForDate) return a.doneForDate ? 1 : -1;
      if (a.isEvent !== b.isEvent) return a.isEvent ? 1 : -1;
      if (a.status === "MISSED" && b.status !== "MISSED") return -1;
      if (b.status === "MISSED" && a.status !== "MISSED") return 1;
      return a.title.localeCompare(b.title);
    });

  return NextResponse.json({
    date,
    entries,
    totals: {
      totalMinutes: requestMinutes + taskMinutes,
      nonWorkMinutes,
      requestMinutes,
      taskMinutes,
      count: entries.length,
    },
    dueTasks,
    requests: assignedRequests.map((r) => ({
      id: r.id,
      number: r.number,
      code: fmtRequestNumber(r.number),
      title: r.title,
      status: r.status,
      categoryName: r.category.name,
    })),
    tasks: myTasks.map((t) => ({
      id: t.id,
      title: t.title,
      recurrence: t.recurrence,
      recurrenceLabel: recurrenceLabel(t.recurrence),
      excludeFromWorkHours: t.excludeFromWorkHours,
      isEvent: t.isEvent,
      isCreator: t.userId === me.id,
      parentTaskId: t.parentTaskId ?? null,
      parentTaskTitle: t.parentTask?.title ?? null,
    })),
    users,
  });
}

/**
 * POST /api/tasks/day-calendar
 * Create a new effort entry (Request WorkLog or Task log) from the calendar view.
 */
export async function POST(request: NextRequest) {
  const me = await sessionUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: Record<string, unknown> = {};
  let file: File | null = null;
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("multipart/form-data")) {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return NextResponse.json({ error: "invalid_form" }, { status: 400 });
    }
    for (const [k, v] of form.entries()) {
      if (k === "file" && v instanceof File) file = v;
      else body[k] = typeof v === "string" ? v : String(v);
    }
  } else {
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    }
  }

  const source = body.source === "REQUEST" ? "REQUEST" : body.source === "TASK" ? "TASK" : null;
  const targetId = typeof body.targetId === "string" ? body.targetId.trim() : "";
  const date = typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : istDateKey();
  const bounds = dayUtcBounds(date);
  if (!source || !targetId || !bounds) {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }
  const { dayStartUtc } = bounds;

  const rawStartMin = clampInt(body.startMin, 0, 1435);
  const rawEndMin = clampInt(body.endMin, 1, 1440);
  const isEventBody = asBool(body.isEvent, false);
  if (!isEventBody && rawStartMin !== null && rawEndMin !== null && rawEndMin <= rawStartMin) {
    return NextResponse.json({ error: "end_after_start" }, { status: 400 });
  }
  const startMin = rawStartMin;
  const endMin = isEventBody ? (rawStartMin ?? null) : rawEndMin;

  const slotSpan = !isEventBody && startMin !== null && endMin !== null ? endMin - startMin : null;
  const actualMinutes = isEventBody
    ? 0
    : clampInt(body.actualMinutes ?? slotSpan, 0, 1440);
  if (actualMinutes === null) {
    return NextResponse.json({ error: "actual_minutes_required" }, { status: 400 });
  }
  if (!isEventBody && slotSpan !== null && actualMinutes > slotSpan) {
    return NextResponse.json(
      { error: "effort_exceeds_slot_duration" },
      { status: 400 }
    );
  }

  const note = typeof body.note === "string" ? body.note.trim() || null : null;
  let parsedRawBreakdown: unknown = body.effortBreakdown;
  if (typeof parsedRawBreakdown === "string") {
    try {
      parsedRawBreakdown = JSON.parse(parsedRawBreakdown);
    } catch {
      parsedRawBreakdown = undefined;
    }
  }
  const effortBreakdown: EffortBreakdown = parsedRawBreakdown
    ? normalizeEffortBreakdown(parsedRawBreakdown, {}, actualMinutes, startMin, endMin)
    : body.onLeave !== undefined || body.onHoliday !== undefined || body.beyondHoursOffice !== undefined || body.beyondHoursHome !== undefined
      ? normalizeEffortBreakdown(
          null,
          {
            onLeave: asBool(body.onLeave),
            onHoliday: asBool(body.onHoliday),
            beyondHoursOffice: asBool(body.beyondHoursOffice),
            beyondHoursHome: asBool(body.beyondHoursHome),
          },
          actualMinutes,
          startMin,
          endMin
        )
      : defaultEffortBreakdown(startMin, endMin, actualMinutes);

  if (parsedRawBreakdown) {
    const breakdownErr = validateEffortBreakdown(effortBreakdown, actualMinutes);
    if (breakdownErr) {
      return NextResponse.json({ error: "invalid_breakdown", detail: breakdownErr }, { status: 400 });
    }
  }
  const derivedFlags = legacyFlagsFromBreakdown(effortBreakdown);
  const onLeave = derivedFlags.onLeave;
  const beyondHoursOffice = derivedFlags.beyondHoursOffice;
  const beyondHoursHome = derivedFlags.beyondHoursHome;
  const onHoliday = derivedFlags.onHoliday;
  const requestedByUserId =
    typeof body.requestedByUserId === "string" && body.requestedByUserId.trim()
      ? body.requestedByUserId.trim()
      : null;
  const onBehalfOfUserId =
    typeof body.onBehalfOfUserId === "string" && body.onBehalfOfUserId.trim()
      ? body.onBehalfOfUserId.trim()
      : null;
  const viewerIds = parseViewerIds(body.viewerIds, me.id);

  if (source === "REQUEST") {
    if (actualMinutes < 1) {
      return NextResponse.json({ error: "actual_minutes_required" }, { status: 400 });
    }
    if (startMin === null || endMin === null) {
      return NextResponse.json({ error: "time_slot_required" }, { status: 400 });
    }
    const req = await prisma.request.findUnique({
      where: { id: targetId },
      include: { workers: { where: { userId: me.id }, select: { id: true } } },
    });
    if (!req) return NextResponse.json({ error: "request_not_found" }, { status: 404 });
    if (req.assignedPocId !== me.id && req.workers.length === 0) {
      return NextResponse.json({ error: "only_assignee_or_worker_can_work" }, { status: 403 });
    }

    const startedAt = new Date(dayStartUtc.getTime() + startMin * 60000);
    const endedAt = new Date(dayStartUtc.getTime() + endMin * 60000);
    const location = typeof body.location === "string" ? body.location.trim() || null : null;
    const inCampus = body.inCampus !== undefined ? asBool(body.inCampus, true) : true;

    const workLog = await prisma.workLog.create({
      data: {
        requestId: req.id,
        pocId: me.id,
        startedAt,
        endedAt,
        minutes: actualMinutes,
        note,
        location,
        inCampus,
        onLeave,
        beyondHoursOffice,
        beyondHoursHome,
        onHoliday,
        effortBreakdown,
        requestedByUserId,
        ...(viewerIds.length > 0
          ? { viewers: { createMany: { data: viewerIds.map((userId) => ({ userId })) } } }
          : {}),
      },
    });
    await prisma.request.update({
      where: { id: req.id },
      data: { totalWorkMinutes: { increment: actualMinutes } },
    });
    await prisma.requestEvent.create({
      data: {
        requestId: req.id,
        userId: me.id,
        type: "STOPPED",
        message: `${me.name} logged ${actualMinutes} min on ${date}${note ? ` — ${note}` : ""}`,
        minutesWorked: actualMinutes,
      },
    });

    void resolveEffortAudience("REQUEST", workLog.id)
      .then(({ audienceIds }) =>
        notifyEffortLogged({
          source: "REQUEST",
          id: workLog.id,
          title: `${fmtRequestNumber(req.number)} — ${req.title}`,
          date,
          startMin,
          endMin,
          actualMinutes,
          note,
          worker: { id: me.id, name: me.name },
          recipientUserIds: audienceIds,
        })
      )
      .catch((e) => console.error("notifyEffortLogged (REQUEST) failed:", e));

    return NextResponse.json({ id: workLog.id, source: "REQUEST" }, { status: 201 });
  }

  // source === "TASK"
  const task = await prisma.recurringTask.findUnique({
    where: { id: targetId },
    include: {
      user: { select: { id: true, name: true } },
      assignees: { select: { userId: true } },
    },
  });
  if (!task) return NextResponse.json({ error: "task_not_found" }, { status: 404 });
  const actor = await resolveLogActorForTask(task, me, onBehalfOfUserId);
  if (!actor.allowed) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const logUserId = actor.effectiveUserId;
  const onBehalfName = actor.isOnBehalf
    ? logUserId === task.userId
      ? task.user.name
      : (
          await prisma.appUser.findUnique({
            where: { id: logUserId },
            select: { name: true },
          })
        )?.name ?? "user"
    : null;
  const isEventTask = Boolean(task.isEvent);
  const effectiveActualMinutes = isEventTask ? 0 : actualMinutes;
  const effectiveStartMin = isEventTask ? startMin : startMin;
  const effectiveEndMin = isEventTask ? startMin : endMin;

  if (!isEventTask && !task.excludeFromWorkHours && effectiveActualMinutes < 1) {
    return NextResponse.json({ error: "actual_minutes_required" }, { status: 400 });
  }
  if (!isEventTask && startMin !== null && endMin !== null && endMin <= startMin) {
    return NextResponse.json({ error: "end_after_start" }, { status: 400 });
  }
  if (
    !isEventTask &&
    startMin !== null &&
    endMin !== null &&
    effectiveActualMinutes > endMin - startMin
  ) {
    return NextResponse.json(
      { error: "effort_exceeds_slot_duration" },
      { status: 400 }
    );
  }

  if (file) {
    if (file.size === 0) return NextResponse.json({ error: "no_file" }, { status: 400 });
    if (file.size > MAX_PDF_BYTES) return NextResponse.json({ error: "file_too_large" }, { status: 400 });
    const mime = file.type || ALLOWED_TASK_PDF;
    if (mime !== ALLOWED_TASK_PDF && !(file.name || "").toLowerCase().endsWith(".pdf")) {
      return NextResponse.json({ error: "unsupported_type" }, { status: 400 });
    }
  }

  const schedule: TaskSchedule = {
    recurrence: task.recurrence,
    weekday: task.weekday,
    dayOfMonth: task.dayOfMonth,
    monthOfYear: task.monthOfYear,
    anchorMonth: task.anchorMonth,
    specificDate: task.specificDate,
  };
  const canonicalKey = periodKeyFor(schedule, dayStartUtc);
  const existing = await prisma.recurringTaskLog.findUnique({
    where: { taskId_periodKey_userId: { taskId: task.id, periodKey: canonicalKey, userId: logUserId } },
    select: { id: true, status: true },
  });

  const useMultiKey =
    task.recurrence === "OPEN" ||
    task.recurrence === "ONE_TIME" ||
    existing?.status === "COMPLETED";
  const key = useMultiKey
    ? `${date}#${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
    : canonicalKey;

  const log = useMultiKey
    ? await prisma.recurringTaskLog.create({
        data: {
          taskId: task.id,
          userId: logUserId,
          loggedByUserId: me.id,
          periodKey: key,
          status: "COMPLETED",
          minutes: effectiveActualMinutes,
          startMin: effectiveStartMin,
          endMin: effectiveEndMin,
          note,
          logDate: dayStartUtc,
          loggedAt: new Date(),
          onLeave,
          beyondHoursOffice,
          beyondHoursHome,
          onHoliday,
          effortBreakdown,
          requestedByUserId,
        },
      })
    : await prisma.recurringTaskLog.upsert({
        where: { taskId_periodKey_userId: { taskId: task.id, periodKey: key, userId: logUserId } },
        update: {
          status: "COMPLETED",
          loggedByUserId: me.id,
          minutes: effectiveActualMinutes,
          startMin: effectiveStartMin,
          endMin: effectiveEndMin,
          note,
          logDate: dayStartUtc,
          loggedAt: new Date(),
          onLeave,
          beyondHoursOffice,
          beyondHoursHome,
          onHoliday,
          effortBreakdown,
          requestedByUserId,
        },
        create: {
          taskId: task.id,
          userId: logUserId,
          loggedByUserId: me.id,
          periodKey: key,
          status: "COMPLETED",
          minutes: effectiveActualMinutes,
          startMin: effectiveStartMin,
          endMin: effectiveEndMin,
          note,
          logDate: dayStartUtc,
          loggedAt: new Date(),
          onLeave,
          beyondHoursOffice,
          beyondHoursHome,
          onHoliday,
          effortBreakdown,
          requestedByUserId,
        },
      });

  if (viewerIds.length > 0) {
    await prisma.effortViewer.deleteMany({ where: { taskLogId: log.id } });
    await prisma.effortViewer.createMany({
      data: viewerIds.map((userId) => ({ taskLogId: log.id, userId })),
    });
  }

  if (file) {
    const buf = Buffer.from(await file.arrayBuffer());
    const name = (file.name || "work-proof.pdf").replace(/["\\]/g, "");
    const att = await prisma.taskLogAttachment.create({
      data: {
        logId: log.id,
        name: name.toLowerCase().endsWith(".pdf") ? name : `${name}.pdf`,
        mime: ALLOWED_TASK_PDF,
        size: buf.length,
        data: buf,
        uploadedById: me.id,
      },
      select: { name: true, size: true },
    });
    await logTaskEvent({
      taskId: task.id,
      logId: log.id,
      userId: me.id,
      periodKey: key,
      type: "ATTACHMENT",
      message: `Uploaded PDF "${att.name}" (${Math.max(1, Math.round(att.size / 1024))} KB)`,
      minutes: actualMinutes,
      status: "COMPLETED",
    });
  }

  await logTaskEvent({
    taskId: task.id,
    logId: log.id,
    userId: me.id,
    periodKey: key,
    type: "CREATED",
    message: `Logged ${actualMinutes} min for ${date}${onBehalfName ? ` (on behalf of ${onBehalfName})` : ""}${note ? ` — ${note}` : ""}`,
    minutes: actualMinutes,
    status: "COMPLETED",
  });

  const closeTask = asBool(body.closeTask, false);
  let taskClosed = false;
  if (
    closeTask &&
    !actor.isOnBehalf &&
    (task.recurrence === "OPEN" || task.recurrence === "ONE_TIME") &&
    (task.userId === me.id || me.role === "ADMIN") &&
    task.active
  ) {
    await prisma.recurringTask.update({
      where: { id: task.id },
      data: { active: false },
    });
    await logTaskEvent({
      taskId: task.id,
      userId: me.id,
      type: "TASK_UPDATED",
      message: `Closed task "${task.title}" after logging effort`,
    });
    taskClosed = true;
  }

  void resolveEffortAudience("TASK", log.id)
    .then(({ audienceIds }) =>
      notifyEffortLogged({
        source: "TASK",
        id: log.id,
        title: task.title,
        date,
        startMin,
        endMin,
        actualMinutes,
        note,
        worker: { id: me.id, name: me.name },
        recipientUserIds: audienceIds,
      })
    )
    .catch((e) => console.error("notifyEffortLogged (TASK) failed:", e));

  return NextResponse.json({ id: log.id, source: "TASK", taskClosed }, { status: 201 });
}

/**
 * PATCH /api/tasks/day-calendar
 * Edit an existing effort entry (Request WorkLog or Task log).
 */
export async function PATCH(request: NextRequest) {
  const me = await sessionUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  const source = body.source === "REQUEST" ? "REQUEST" : body.source === "TASK" ? "TASK" : null;
  const id = typeof body.id === "string" ? body.id.trim() : "";
  const requestedTargetId =
    typeof body.targetId === "string" && body.targetId.trim() ? body.targetId.trim() : null;
  if (!source || !id) {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }

  const isEventBody = asBool(body.isEvent, false);
  const rawStartMin = clampInt(body.startMin, 0, 1435);
  const rawEndMin = clampInt(body.endMin, isEventBody ? 0 : 1, 1440);
  if (!isEventBody && rawStartMin !== null && rawEndMin !== null && rawEndMin <= rawStartMin) {
    return NextResponse.json({ error: "end_after_start" }, { status: 400 });
  }
  const startMin = rawStartMin;
  const endMin = isEventBody ? rawStartMin : rawEndMin;

  const note = typeof body.note === "string" ? body.note.trim() || null : null;
  let parsedRawBreakdown: unknown = body.effortBreakdown;
  if (typeof parsedRawBreakdown === "string") {
    try {
      parsedRawBreakdown = JSON.parse(parsedRawBreakdown);
    } catch {
      parsedRawBreakdown = undefined;
    }
  }
  const hasRequestedBy = Object.prototype.hasOwnProperty.call(body, "requestedByUserId");
  const requestedByUserId =
    typeof body.requestedByUserId === "string" && body.requestedByUserId.trim()
      ? body.requestedByUserId.trim()
      : null;
  const hasViewers = Object.prototype.hasOwnProperty.call(body, "viewerIds");
  const viewerIds = hasViewers ? parseViewerIds(body.viewerIds, me.id) : [];

  const resolvePatchBreakdown = (
    actualMinutes: number,
    existingFlags: {
      onLeave: boolean;
      onHoliday: boolean;
      beyondHoursOffice: boolean;
      beyondHoursHome: boolean;
      effortBreakdown: unknown;
    }
  ): { breakdown: EffortBreakdown; flags: ReturnType<typeof legacyFlagsFromBreakdown>; error: string | null } => {
    const breakdown = parsedRawBreakdown
      ? normalizeEffortBreakdown(parsedRawBreakdown, {}, actualMinutes, startMin, endMin)
      : normalizeEffortBreakdown(existingFlags.effortBreakdown, existingFlags, actualMinutes, startMin, endMin);
    if (parsedRawBreakdown) {
      const err = validateEffortBreakdown(breakdown, actualMinutes);
      if (err) return { breakdown, flags: legacyFlagsFromBreakdown(breakdown), error: err };
    }
    return { breakdown, flags: legacyFlagsFromBreakdown(breakdown), error: null };
  };

  if (source === "REQUEST") {
    const existing = await prisma.workLog.findUnique({
      where: { id },
      include: { request: { select: { id: true, number: true, title: true, totalWorkMinutes: true } } },
    });
    if (!existing) return NextResponse.json({ error: "not_found" }, { status: 404 });
    if (existing.pocId !== me.id) return NextResponse.json({ error: "forbidden" }, { status: 403 });

    let nextRequestId = existing.requestId;
    let movedFromReq: { id: string; number: number; title: string; totalWorkMinutes: number } | null = null;
    let targetReq: { id: string; number: number; title: string; totalWorkMinutes: number } | null = null;

    if (requestedTargetId && requestedTargetId !== existing.requestId) {
      const candidate = await prisma.request.findUnique({
        where: { id: requestedTargetId },
        select: {
          id: true,
          number: true,
          title: true,
          assignedPocId: true,
          totalWorkMinutes: true,
          workers: { select: { userId: true } },
        },
      });
      if (!candidate) return NextResponse.json({ error: "request_not_found" }, { status: 404 });
      const canAccess =
        candidate.assignedPocId === me.id ||
        candidate.workers.some((w) => w.userId === me.id);
      if (!canAccess) return NextResponse.json({ error: "forbidden_target_request" }, { status: 403 });
      nextRequestId = candidate.id;
      movedFromReq = existing.request;
      targetReq = {
        id: candidate.id,
        number: candidate.number,
        title: candidate.title,
        totalWorkMinutes: candidate.totalWorkMinutes,
      };
    }

    const date =
      typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
        ? body.date
        : istDateKey(existing.endedAt ?? existing.startedAt);
    const bounds = dayUtcBounds(date);
    if (!bounds) return NextResponse.json({ error: "bad_date" }, { status: 400 });

    const actualMinutes = clampInt(body.actualMinutes ?? existing.minutes, 1, 1440);
    if (!actualMinutes) return NextResponse.json({ error: "actual_minutes_required" }, { status: 400 });
    if (startMin !== null && endMin !== null && actualMinutes > endMin - startMin) {
      return NextResponse.json(
        { error: "effort_exceeds_slot_duration" },
        { status: 400 }
      );
    }

    const resolved = resolvePatchBreakdown(actualMinutes, existing);
    if (resolved.error) {
      return NextResponse.json({ error: "invalid_breakdown", detail: resolved.error }, { status: 400 });
    }

    const startedAt =
      startMin !== null
        ? new Date(bounds.dayStartUtc.getTime() + startMin * 60000)
        : existing.startedAt;
    const endedAt =
      endMin !== null
        ? new Date(bounds.dayStartUtc.getTime() + endMin * 60000)
        : existing.endedAt ?? new Date(startedAt.getTime() + actualMinutes * 60000);
    const location = typeof body.location === "string" ? body.location.trim() || null : existing.location;
    const inCampus = body.inCampus !== undefined ? asBool(body.inCampus, existing.inCampus) : existing.inCampus;

    await prisma.workLog.update({
      where: { id },
      data: {
        requestId: nextRequestId,
        startedAt,
        endedAt,
        minutes: actualMinutes,
        note,
        location,
        inCampus,
        onLeave: resolved.flags.onLeave,
        beyondHoursOffice: resolved.flags.beyondHoursOffice,
        beyondHoursHome: resolved.flags.beyondHoursHome,
        onHoliday: resolved.flags.onHoliday,
        effortBreakdown: resolved.breakdown,
        ...(hasRequestedBy ? { requestedByUserId } : {}),
      },
    });

    if (hasViewers) {
      await prisma.effortViewer.deleteMany({ where: { workLogId: id } });
      if (viewerIds.length > 0) {
        await prisma.effortViewer.createMany({
          data: viewerIds.map((userId) => ({ workLogId: id, userId })),
        });
      }
    }

    if (movedFromReq && targetReq) {
      await prisma.request.update({
        where: { id: movedFromReq.id },
        data: { totalWorkMinutes: Math.max(0, movedFromReq.totalWorkMinutes - existing.minutes) },
      });
      await prisma.request.update({
        where: { id: targetReq.id },
        data: { totalWorkMinutes: Math.max(0, targetReq.totalWorkMinutes + actualMinutes) },
      });
      await prisma.requestEvent.create({
        data: {
          requestId: movedFromReq.id,
          userId: me.id,
          type: "STOPPED",
          message: `${me.name} moved work log (${existing.minutes} min) to ${fmtRequestNumber(targetReq.number)} — ${targetReq.title}`,
          minutesWorked: 0,
        },
      });
      await prisma.requestEvent.create({
        data: {
          requestId: targetReq.id,
          userId: me.id,
          type: "STOPPED",
          message: `${me.name} moved work log from ${fmtRequestNumber(movedFromReq.number)} (${existing.minutes} → ${actualMinutes} min)${note ? ` — ${note}` : ""}`,
          minutesWorked: actualMinutes,
        },
      });
    } else {
      const delta = actualMinutes - existing.minutes;
      if (delta !== 0) {
        await prisma.request.update({
          where: { id: existing.requestId },
          data: { totalWorkMinutes: Math.max(0, existing.request.totalWorkMinutes + delta) },
        });
      }

      await prisma.requestEvent.create({
        data: {
          requestId: existing.requestId,
          userId: me.id,
          type: "STOPPED",
          message: `${me.name} updated work log (${existing.minutes} → ${actualMinutes} min)${note ? ` — ${note}` : ""}`,
          minutesWorked: actualMinutes,
        },
      });
    }

    return NextResponse.json({ ok: true });
  }

  // source === "TASK"
  const existing = await prisma.recurringTaskLog.findUnique({
    where: { id },
    include: {
      task: {
        select: {
          id: true,
          title: true,
          userId: true,
          recurrence: true,
          weekday: true,
          dayOfMonth: true,
          monthOfYear: true,
          anchorMonth: true,
          specificDate: true,
          active: true,
          excludeFromWorkHours: true,
          isEvent: true,
        },
      },
    },
  });
  if (!existing) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (existing.userId !== me.id) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  let nextLogDate = existing.logDate;
  if (typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
    nextLogDate = istDateFromString(body.date) ?? existing.logDate;
  }

  let effectiveTask = existing.task;
  let nextTaskId = existing.taskId;
  let nextPeriodKey = existing.periodKey;
  let movedFromTitle: string | null = null;

  if (requestedTargetId && requestedTargetId !== existing.taskId) {
    const targetTask = await prisma.recurringTask.findUnique({
      where: { id: requestedTargetId },
      include: { assignees: { select: { userId: true } } },
    });
    if (!targetTask) return NextResponse.json({ error: "task_not_found" }, { status: 404 });
    if (!canLogOnTask(targetTask, me)) {
      return NextResponse.json({ error: "forbidden_target_task" }, { status: 403 });
    }

    const refDate = nextLogDate ?? new Date();
    const dateKeyForTarget =
      typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
        ? body.date
        : istDateKey(refDate);

    if (targetTask.recurrence === "OPEN" || targetTask.recurrence === "ONE_TIME") {
      nextPeriodKey = `${dateKeyForTarget}#${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    } else {
      const canonicalKey = periodKeyFor(
        {
          recurrence: targetTask.recurrence,
          weekday: targetTask.weekday,
          dayOfMonth: targetTask.dayOfMonth,
          monthOfYear: targetTask.monthOfYear,
          anchorMonth: targetTask.anchorMonth,
          specificDate: targetTask.specificDate,
        },
        refDate
      );
      const conflict = await prisma.recurringTaskLog.findUnique({
        where: {
          taskId_periodKey_userId: {
            taskId: targetTask.id,
            periodKey: canonicalKey,
            userId: existing.userId,
          },
        },
        select: { id: true, status: true, minutes: true },
      });
      if (!conflict) {
        nextPeriodKey = canonicalKey;
      } else if (conflict.status !== "COMPLETED" && conflict.minutes === 0) {
        await prisma.recurringTaskLog.delete({ where: { id: conflict.id } });
        nextPeriodKey = canonicalKey;
      } else {
        nextPeriodKey = `${dateKeyForTarget}#${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
      }
    }

    effectiveTask = targetTask;
    nextTaskId = targetTask.id;
    movedFromTitle = existing.task.title;
  }

  const isEventTask = Boolean(effectiveTask.isEvent);
  const actualMinutes = isEventTask ? 0 : clampInt(body.actualMinutes ?? existing.minutes, 0, 1440);
  if (actualMinutes === null || (!isEventTask && !effectiveTask.excludeFromWorkHours && actualMinutes < 1)) {
    return NextResponse.json({ error: "actual_minutes_required" }, { status: 400 });
  }
  const taskStartMin = startMin;
  const taskEndMin = isEventTask ? startMin : endMin;
  if (!isEventTask && taskStartMin !== null && taskEndMin !== null && actualMinutes > taskEndMin - taskStartMin) {
    return NextResponse.json(
      { error: "effort_exceeds_slot_duration" },
      { status: 400 }
    );
  }

  const resolved = isEventTask
    ? {
        breakdown: normalizeEffortBreakdown(existing.effortBreakdown, existing, 0, taskStartMin, taskEndMin),
        flags: legacyFlagsFromBreakdown(normalizeEffortBreakdown(existing.effortBreakdown, existing, 0, taskStartMin, taskEndMin)),
        error: null,
      }
    : resolvePatchBreakdown(actualMinutes, existing);
  if (resolved.error) {
    return NextResponse.json({ error: "invalid_breakdown", detail: resolved.error }, { status: 400 });
  }

  await prisma.recurringTaskLog.update({
    where: { id },
    data: {
      taskId: nextTaskId,
      periodKey: nextPeriodKey,
      status: "COMPLETED",
      minutes: actualMinutes,
      startMin: taskStartMin,
      endMin: taskEndMin,
      note,
      logDate: nextLogDate,
      loggedAt: existing.loggedAt ?? new Date(),
      onLeave: resolved.flags.onLeave,
      beyondHoursOffice: resolved.flags.beyondHoursOffice,
      beyondHoursHome: resolved.flags.beyondHoursHome,
      onHoliday: resolved.flags.onHoliday,
      effortBreakdown: resolved.breakdown,
      ...(hasRequestedBy ? { requestedByUserId } : {}),
    },
  });

  if (hasViewers) {
    await prisma.effortViewer.deleteMany({ where: { taskLogId: id } });
    if (viewerIds.length > 0) {
      await prisma.effortViewer.createMany({
        data: viewerIds.map((userId) => ({ taskLogId: id, userId })),
      });
    }
  }

  if (movedFromTitle) {
    await logTaskEvent({
      taskId: existing.taskId,
      logId: existing.id,
      userId: me.id,
      periodKey: existing.periodKey,
      type: "UPDATED",
      message: `Moved effort (${existing.minutes} min) to "${effectiveTask.title}"`,
      minutes: existing.minutes,
      status: "COMPLETED",
    });
    await logTaskEvent({
      taskId: nextTaskId,
      logId: existing.id,
      userId: me.id,
      periodKey: nextPeriodKey,
      type: "UPDATED",
      message: `Moved effort from "${movedFromTitle}" (${existing.minutes} → ${actualMinutes} min)${note ? ` — ${note}` : ""}`,
      minutes: actualMinutes,
      status: "COMPLETED",
    });
  } else {
    await logTaskEvent({
      taskId: existing.taskId,
      logId: existing.id,
      userId: me.id,
      periodKey: existing.periodKey,
      type: "UPDATED",
      message: `Updated effort (${existing.minutes} → ${actualMinutes} min)${note ? ` — ${note}` : ""}`,
      minutes: actualMinutes,
      status: "COMPLETED",
    });
  }

  const closeTask = asBool(body.closeTask, false);
  let taskClosed = false;
  if (
    closeTask &&
    (effectiveTask.recurrence === "OPEN" || effectiveTask.recurrence === "ONE_TIME") &&
    (effectiveTask.userId === me.id || me.role === "ADMIN") &&
    effectiveTask.active
  ) {
    await prisma.recurringTask.update({
      where: { id: nextTaskId },
      data: { active: false },
    });
    await logTaskEvent({
      taskId: nextTaskId,
      userId: me.id,
      type: "TASK_UPDATED",
      message: `Closed task "${effectiveTask.title}" after updating effort`,
    });
    taskClosed = true;
  }

  return NextResponse.json({ ok: true, taskClosed });
}

/**
 * DELETE /api/tasks/day-calendar?source=TASK|REQUEST&id=...
 * Removes or clears an effort entry from the calendar.
 */
export async function DELETE(request: NextRequest) {
  const me = await sessionUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const url = new URL(request.url);
  const source = url.searchParams.get("source");
  const id = url.searchParams.get("id") || "";
  if ((source !== "REQUEST" && source !== "TASK") || !id) {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }

  if (source === "REQUEST") {
    const existing = await prisma.workLog.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "not_found" }, { status: 404 });
    if (existing.pocId !== me.id) return NextResponse.json({ error: "forbidden" }, { status: 403 });

    await prisma.workLog.delete({ where: { id } });
    const req = await prisma.request.findUnique({
      where: { id: existing.requestId },
      select: { totalWorkMinutes: true },
    });
    if (req) {
      await prisma.request.update({
        where: { id: existing.requestId },
        data: { totalWorkMinutes: Math.max(0, req.totalWorkMinutes - existing.minutes) },
      });
    }
    await prisma.requestEvent.create({
      data: {
        requestId: existing.requestId,
        userId: me.id,
        type: "STOPPED",
        message: `${me.name} removed work log (${existing.minutes} min)`,
      },
    });
    return NextResponse.json({ ok: true });
  }

  const existing = await prisma.recurringTaskLog.findUnique({
    where: { id },
    include: { attachments: { select: { name: true } } },
  });
  if (!existing) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (existing.userId !== me.id) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  if (existing.periodKey.includes("#")) {
    await prisma.recurringTaskLog.delete({ where: { id } });
  } else {
    await prisma.taskLogAttachment.deleteMany({ where: { logId: id } });
    await prisma.effortViewer.deleteMany({ where: { taskLogId: id } });
    await prisma.effortComment.deleteMany({ where: { taskLogId: id } });
    await prisma.recurringTaskLog.update({
      where: { id },
      data: {
        status: "PENDING",
        minutes: 0,
        startMin: null,
        endMin: null,
        note: null,
        logDate: null,
        loggedAt: null,
        onLeave: false,
        beyondHoursOffice: false,
        beyondHoursHome: false,
        onHoliday: false,
        requestedByUserId: null,
      },
    });
  }

  await logTaskEvent({
    taskId: existing.taskId,
    logId: existing.periodKey.includes("#") ? null : existing.id,
    userId: me.id,
    periodKey: existing.periodKey,
    type: "CLEARED",
    message: `Removed effort log for ${existing.periodKey} (was ${existing.minutes} min)`,
  });

  return NextResponse.json({ ok: true });
}

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sessionUser } from "@/lib/requests";
import { getSupervisedUserIds } from "@/lib/supervision";
import {
  periodKeyFor,
  syncTaskLogs,
  reminderTimeOf,
  scheduleDescription,
  istDateFromString,
  logTaskEvent,
  isDueEligibleTask,
  type TaskSchedule,
} from "@/lib/tasks";

export const dynamic = "force-dynamic";

const RECURRENCES = [
  "OPEN",
  "DAILY",
  "WEEKLY",
  "MONTHLY",
  "QUARTERLY",
  "HALF_YEARLY",
  "YEARLY",
  "ONE_TIME",
];

type LogRow = {
  id: string;
  userId: string;
  periodKey: string;
  status: string;
  minutes: number;
  note: string | null;
  logDate: Date | null;
  loggedAt: Date | null;
  user?: { id: string; username: string; name: string } | null;
};

function serializeLog(l: LogRow) {
  return {
    id: l.id,
    userId: l.userId,
    periodKey: l.periodKey,
    status: l.status,
    minutes: l.minutes,
    note: l.note,
    logDate: l.logDate?.toISOString?.() ?? l.logDate ?? null,
    loggedAt: l.loggedAt?.toISOString?.() ?? l.loggedAt,
    user: l.user ? { id: l.user.id, username: l.user.username, name: l.user.name } : undefined,
  };
}

function serialize(t: any, meId: string, supervisedSet: Set<string>) {
  const schedule: TaskSchedule = {
    recurrence: t.recurrence,
    weekday: t.weekday,
    dayOfMonth: t.dayOfMonth,
    monthOfYear: t.monthOfYear,
    anchorMonth: t.anchorMonth,
    specificDate: t.specificDate,
  };
  const cur = periodKeyFor(schedule);
  const logs: LogRow[] = t.logs ?? [];
  const mine = logs.find((l) => l.periodKey === cur && l.userId === meId) ?? null;
  const participants = [
    t.user ? { id: t.user.id, username: t.user.username, name: t.user.name, role: "CREATOR" } : null,
    ...(t.assignees ?? []).map((a: any) =>
      a.user
        ? { id: a.user.id, username: a.user.username, name: a.user.name, role: "ASSIGNEE" }
        : null
    ),
  ].filter(Boolean);

  return {
    id: t.id,
    title: t.title,
    description: t.description,
    recurrence: t.recurrence,
    weekday: t.weekday,
    dayOfMonth: t.dayOfMonth,
    monthOfYear: t.monthOfYear,
    anchorMonth: t.anchorMonth,
    specificDate: t.specificDate?.toISOString?.() ?? t.specificDate ?? null,
    scheduleText: scheduleDescription(schedule),
    reminderEnabled: t.reminderEnabled,
    reminderTime: reminderTimeOf(t),
    excludeFromWorkHours: Boolean(t.excludeFromWorkHours),
    isEvent: Boolean(t.isEvent),
    createdByUserId: t.createdByUserId ?? null,
    createdByUser: t.createdByUser
      ? { id: t.createdByUser.id, username: t.createdByUser.username, name: t.createdByUser.name }
      : null,
    isTransferredTask: Boolean(t.createdByUserId && t.createdByUserId !== t.userId),
    active: t.active,
    parentTaskId: t.parentTaskId ?? null,
    parentTask: t.parentTask ? { id: t.parentTask.id, title: t.parentTask.title } : null,
    subTaskCount: t._count?.subTasks ?? 0,
    createdAt: t.createdAt?.toISOString?.() ?? t.createdAt,
    updatedAt: t.updatedAt?.toISOString?.() ?? t.updatedAt,
    user: t.user ? { id: t.user.id, username: t.user.username, name: t.user.name } : undefined,
    assignees: (t.assignees ?? [])
      .map((a: any) =>
        a.user ? { id: a.user.id, username: a.user.username, name: a.user.name } : null
      )
      .filter(Boolean),
    viewers: (t.viewers ?? [])
      .map((v: any) =>
        v.user ? { id: v.user.id, username: v.user.username, name: v.user.name } : null
      )
      .filter(Boolean),
    requesters: (t.requesters ?? [])
      .map((r: any) =>
        r.user ? { id: r.user.id, username: r.user.username, name: r.user.name } : null
      )
      .filter(Boolean),
    participants,
    isCreator: t.userId === meId,
    isDirectParticipant:
      t.userId === meId ||
      (t.assignees ?? []).some((a: any) => a.userId === meId || a.user?.id === meId),
    canLog:
      t.userId === meId ||
      (t.assignees ?? []).some((a: any) => a.userId === meId || a.user?.id === meId) ||
      (t.viewers ?? []).some((v: any) => v.userId === meId || v.user?.id === meId) ||
      supervisedSet.has(t.userId),
    logOnBehalfOf:
      !(
        t.userId === meId ||
        (t.assignees ?? []).some((a: any) => a.userId === meId || a.user?.id === meId)
      ) &&
      ((t.viewers ?? []).some((v: any) => v.userId === meId || v.user?.id === meId) ||
        supervisedSet.has(t.userId)) &&
      t.user
        ? { id: t.user.id, username: t.user.username, name: t.user.name }
        : null,
    currentLog: mine ? serializeLog(mine) : null,
    currentPeriod: cur,
    logs: logs.map(serializeLog),
    logCount: logs.length,
  };
}

// GET /api/tasks — tasks the signed-in user created or is assigned to.
export async function GET() {
  const me = await sessionUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  await syncTaskLogs(me.id);
  const supervisedIds = await getSupervisedUserIds(me);
  const supervisedSet = new Set(supervisedIds);

  const tasks = await prisma.recurringTask.findMany({
    where: {
      OR: [
        { userId: me.id },
        { assignees: { some: { userId: me.id } } },
        { viewers: { some: { userId: me.id } } },
        { requesters: { some: { userId: me.id } } },
        ...(supervisedIds.length > 0 ? [{ userId: { in: supervisedIds } }] : []),
      ],
    },
    orderBy: { createdAt: "desc" },
    include: {
      user: { select: { id: true, username: true, name: true } },
      createdByUser: { select: { id: true, username: true, name: true } },
      parentTask: { select: { id: true, title: true } },
      assignees: { include: { user: { select: { id: true, username: true, name: true } } } },
      viewers: { include: { user: { select: { id: true, username: true, name: true } } } },
      requesters: { include: { user: { select: { id: true, username: true, name: true } } } },
      logs: {
        orderBy: { periodKey: "desc" },
        take: 60,
        include: { user: { select: { id: true, username: true, name: true } } },
      },
      _count: { select: { logs: true, subTasks: true } },
    },
  });

  const serialized = tasks.map((t) => serialize(t, me.id, supervisedSet));
  const dueCount = serialized.filter(
    (t) =>
      t.active &&
      t.isDirectParticipant &&
      isDueEligibleTask(t) &&
      t.currentLog &&
      (t.currentLog.status === "PENDING" || t.currentLog.status === "MISSED")
  ).length;

  return NextResponse.json({ tasks: serialized, dueCount, meId: me.id });
}

// POST /api/tasks — create a task (optionally assigning other people).
export async function POST(request: NextRequest) {
  const me = await sessionUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  const title = String(body.title ?? "").trim();
  const description = typeof body.description === "string" ? body.description.trim() || null : null;
  const recurrence = RECURRENCES.includes(body.recurrence) ? body.recurrence : null;
  if (!title || !recurrence) {
    return NextResponse.json({ error: "missing_fields" }, { status: 400 });
  }

  let weekday: number | null = null;
  let dayOfMonth: number | null = null;
  let monthOfYear: number | null = null;
  let anchorMonth: number | null = null;
  let specificDate: Date | null = null;

  if (recurrence === "WEEKLY") {
    weekday = Number(body.weekday);
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
      return NextResponse.json({ error: "bad_weekday" }, { status: 400 });
    }
  }
  if (["MONTHLY", "QUARTERLY", "HALF_YEARLY", "YEARLY"].includes(recurrence)) {
    dayOfMonth = Number(body.dayOfMonth);
    if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) {
      return NextResponse.json({ error: "bad_day_of_month" }, { status: 400 });
    }
  }
  if (recurrence === "QUARTERLY" || recurrence === "HALF_YEARLY") {
    anchorMonth = Number(body.anchorMonth);
    if (!Number.isInteger(anchorMonth) || anchorMonth < 1 || anchorMonth > 12) {
      anchorMonth = new Date().getUTCMonth() + 1; // default: this month
    }
  }
  if (recurrence === "YEARLY") {
    monthOfYear = Number(body.monthOfYear);
    if (!Number.isInteger(monthOfYear) || monthOfYear < 1 || monthOfYear > 12) {
      return NextResponse.json({ error: "bad_month_of_year" }, { status: 400 });
    }
  }
  if (recurrence === "ONE_TIME" || recurrence === "OPEN") {
    const rawDate = typeof body.specificDate === "string" ? body.specificDate.trim() : "";
    if (rawDate) {
      specificDate = istDateFromString(rawDate);
      if (!specificDate) {
        return NextResponse.json({ error: "bad_specific_date" }, { status: 400 });
      }
    }
  }

  // POC / Admin can create a task and transfer complete ownership to another user
  // so it does not belong to or appear as assigned to the creator.
  const canTransfer = me.role === "POC" || me.role === "ADMIN";
  const transferOwnership = canTransfer && body.transferOwnership === true;
  let taskOwnerId = me.id;
  let transferredOwnerName: string | null = null;
  if (transferOwnership) {
    const ownerUserId = typeof body.ownerUserId === "string" ? body.ownerUserId.trim() : "";
    if (!ownerUserId) {
      return NextResponse.json({ error: "owner_required" }, { status: 400 });
    }
    const ownerUser = await prisma.appUser.findUnique({
      where: { id: ownerUserId },
      select: { id: true, name: true },
    });
    if (!ownerUser) {
      return NextResponse.json({ error: "owner_not_found" }, { status: 404 });
    }
    taskOwnerId = ownerUser.id;
    transferredOwnerName = ownerUser.name;
  }

  // Assignees: other users who must log. Owner is always a participant for
  // viewing/editing, so exclude taskOwnerId from additional assignees.
  const rawAssignees: unknown[] = Array.isArray(body.assigneeIds) ? body.assigneeIds : [];
  const assigneeIds = [
    ...new Set(rawAssignees.map((x) => String(x)).filter((x) => x && x !== taskOwnerId)),
  ];
  let assignees: { userId: string }[] = [];
  if (assigneeIds.length > 0) {
    const found = await prisma.appUser.findMany({
      where: { id: { in: assigneeIds } },
      select: { id: true },
    });
    assignees = found.map((u) => ({ userId: u.id }));
  }

  // Viewers: people who can view the work happening on this task without
  // being required to log hours.
  const rawViewers: unknown[] = Array.isArray(body.viewerIds) ? body.viewerIds : [];
  const viewerIds = [
    ...new Set(rawViewers.map((x) => String(x)).filter((x) => x && x !== taskOwnerId)),
  ];
  let viewers: { userId: string }[] = [];
  if (viewerIds.length > 0) {
    const foundViewers = await prisma.appUser.findMany({
      where: { id: { in: viewerIds } },
      select: { id: true },
    });
    viewers = foundViewers.map((u) => ({ userId: u.id }));
  }

  // Requesters: people (including self and/or others) who requested the task
  // and can monitor its status and logged hours. Defaults to [me.id] when
  // omitted, or [] when transferring ownership completely.
  const rawRequesters: unknown[] = Array.isArray(body.requesterIds)
    ? body.requesterIds
    : transferOwnership
      ? []
      : [me.id];
  const requesterIds = [...new Set(rawRequesters.map((x) => String(x)).filter(Boolean))];
  let requesters: { userId: string }[] = [];
  if (requesterIds.length > 0) {
    const foundRequesters = await prisma.appUser.findMany({
      where: { id: { in: requesterIds } },
      select: { id: true },
    });
    requesters = foundRequesters.map((u) => ({ userId: u.id }));
  }

  const reminderTime =
    typeof body.reminderTime === "string" && /^\d{2}:\d{2}$/.test(body.reminderTime)
      ? body.reminderTime
      : null;

  // Optional 2-level hierarchy: Main Task → Sub-task only.
  const rawParentId = typeof body.parentTaskId === "string" ? body.parentTaskId.trim() : "";
  let parentTaskId: string | null = null;
  if (rawParentId) {
    const parent = await prisma.recurringTask.findUnique({
      where: { id: rawParentId },
      include: { assignees: { select: { userId: true } } },
    });
    if (!parent) {
      return NextResponse.json({ error: "parent_not_found" }, { status: 404 });
    }
    const canUseParent =
      me.role === "ADMIN" ||
      parent.userId === me.id ||
      parent.assignees.some((a) => a.userId === me.id);
    if (!canUseParent) {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }
    if (parent.parentTaskId !== null) {
      return NextResponse.json(
        {
          error: "max_two_levels",
          detail: "Sub-tasks cannot have further sub-tasks (only 2 levels allowed).",
        },
        { status: 400 }
      );
    }
    parentTaskId = parent.id;
  }

  const schedule: TaskSchedule = {
    recurrence,
    weekday,
    dayOfMonth,
    monthOfYear,
    anchorMonth,
    specificDate,
  };
  const currentPeriod = periodKeyFor(schedule);

  // Due participants = owner + assignees when transferred; otherwise assignees (or owner alone).
  const dueUserIds = transferOwnership
    ? [...new Set([taskOwnerId, ...assignees.map((a) => a.userId)])]
    : assignees.length > 0
      ? assignees.map((a) => a.userId)
      : [taskOwnerId];

  const isEvent = body.isEvent === true;

  const task = await prisma.recurringTask.create({
    data: {
      userId: taskOwnerId,
      createdByUserId: me.id,
      title,
      description,
      recurrence,
      weekday,
      dayOfMonth,
      monthOfYear,
      anchorMonth,
      specificDate,
      reminderEnabled: body.reminderEnabled !== false,
      reminderTime,
      excludeFromWorkHours: isEvent || body.excludeFromWorkHours === true,
      isEvent,
      parentTaskId,
      assignees: { create: assignees },
      viewers: { create: viewers },
      requesters: { create: requesters },
      logs: {
        create: dueUserIds.map((uid) => ({
          userId: uid,
          periodKey: currentPeriod,
          status: "PENDING",
        })),
      },
    },
    include: {
      user: { select: { id: true, username: true, name: true } },
      createdByUser: { select: { id: true, username: true, name: true } },
      parentTask: { select: { id: true, title: true } },
      assignees: { include: { user: { select: { id: true, username: true, name: true } } } },
      viewers: { include: { user: { select: { id: true, username: true, name: true } } } },
      requesters: { include: { user: { select: { id: true, username: true, name: true } } } },
      logs: { include: { user: { select: { id: true, username: true, name: true } } } },
      _count: { select: { logs: true, subTasks: true } },
    },
  });

  await logTaskEvent({
    taskId: task.id,
    userId: me.id,
    type: "TASK_CREATED",
    message: transferredOwnerName
      ? parentTaskId
        ? `Created and transferred sub-task "${task.title}" under "${task.parentTask?.title ?? ""}" to ${transferredOwnerName}`
        : `Created and transferred task "${task.title}" to ${transferredOwnerName}`
      : parentTaskId
        ? `Created sub-task "${task.title}" under "${task.parentTask?.title ?? ""}"`
        : `Created main task "${task.title}"`,
  });

  return NextResponse.json({ task: serialize(task, me.id, new Set()) }, { status: 201 });
}

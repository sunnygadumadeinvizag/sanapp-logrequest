import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { fmtRequestNumber, sessionUser } from "@/lib/requests";

export const dynamic = "force-dynamic";

export type ActivityCategory = "TASK" | "EFFORT" | "COMMENT" | "REQUEST";

export type ActivityItem = {
  id: string;
  category: ActivityCategory;
  action: string;
  actionLabel: string;
  title: string;
  message: string;
  minutes?: number | null;
  assetTag?: string | null;
  assetName?: string | null;
  href: string;
  secondaryHref?: string | null;
  secondaryLabel?: string | null;
  createdAt: string;
};

function taskDisplayTitle(task: {
  title: string;
  parentTask?: { title: string } | null;
}): string {
  return task.parentTask?.title ? `${task.parentTask.title} › ${task.title}` : task.title;
}

function mapTaskLogEvent(type: string): { category: ActivityCategory; action: string; label: string } {
  switch (type) {
    case "TASK_CREATED":
      return { category: "TASK", action: "TASK_CREATED", label: "Task created" };
    case "TASK_UPDATED":
      return { category: "TASK", action: "TASK_UPDATED", label: "Task updated" };
    case "ASSIGNEES":
      return { category: "TASK", action: "TASK_UPDATED", label: "Assignees updated" };
    case "CREATED":
      return { category: "EFFORT", action: "EFFORT_LOGGED", label: "Effort logged" };
    case "UPDATED":
      return { category: "EFFORT", action: "EFFORT_EDITED", label: "Effort updated" };
    case "CLEARED":
      return { category: "EFFORT", action: "EFFORT_CLEARED", label: "Effort cleared" };
    case "ATTACHMENT":
      return { category: "EFFORT", action: "ATTACHMENT", label: "PDF attached" };
    case "COMMENT":
      return { category: "COMMENT", action: "EFFORT_COMMENT", label: "Task comment" };
    default:
      return { category: "TASK", action: type, label: type };
  }
}

function mapRequestEvent(type: string): { category: ActivityCategory; action: string; label: string } {
  switch (type) {
    case "CREATED":
      return { category: "REQUEST", action: "REQUEST_CREATED", label: "Request created" };
    case "STOPPED":
      return { category: "EFFORT", action: "WORK_LOGGED", label: "Request work logged" };
    case "STARTED":
      return { category: "EFFORT", action: "WORK_LOGGED", label: "Work timer started" };
    case "COMMENT":
      return { category: "COMMENT", action: "REQUEST_COMMENT", label: "Request comment" };
    case "CLOSED":
      return { category: "REQUEST", action: "REQUEST_UPDATED", label: "Request closed" };
    case "REOPENED":
      return { category: "REQUEST", action: "REQUEST_UPDATED", label: "Request reopened" };
    case "CANCELLED":
      return { category: "REQUEST", action: "REQUEST_UPDATED", label: "Request cancelled" };
    case "ASSIGNED":
    case "TAKEN":
    case "MOVED":
    case "STATUS":
      return { category: "REQUEST", action: "REQUEST_UPDATED", label: `Request ${type.toLowerCase()}` };
    default:
      return { category: "REQUEST", action: "REQUEST_UPDATED", label: type };
  }
}

/**
 * GET /api/activity?userId=&category=&q=&limit=
 * Returns a unified recent-first history of tasks created/updated, effort logs,
 * comments, and requests performed by the user, with direct links to each item.
 */
export async function GET(request: NextRequest) {
  const me = await sessionUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const url = new URL(request.url);
  const requestedUserId = url.searchParams.get("userId")?.trim() || "";
  const targetUserId = requestedUserId || me.id;

  if (targetUserId !== me.id && me.role !== "ADMIN" && me.role !== "POC") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const categoryFilter = url.searchParams.get("category")?.trim().toUpperCase() || "";
  const q = (url.searchParams.get("q")?.trim() || "").toLowerCase();
  const limitRaw = Number(url.searchParams.get("limit") || 300);
  const limit = Number.isFinite(limitRaw) ? Math.max(10, Math.min(500, Math.round(limitRaw))) : 300;

  const [targetUser, taskEvents, createdTasks, effortComments, requestEvents] = await Promise.all([
    prisma.appUser.findUnique({
      where: { id: targetUserId },
      select: { id: true, name: true, username: true },
    }),
    prisma.taskLogEvent.findMany({
      where: { userId: targetUserId },
      orderBy: { createdAt: "desc" },
      take: 150,
      include: {
        task: {
          select: {
            id: true,
            title: true,
            parentTask: { select: { id: true, title: true } },
          },
        },
      },
    }),
    prisma.recurringTask.findMany({
      where: { userId: targetUserId },
      orderBy: { createdAt: "desc" },
      take: 60,
      include: {
        parentTask: { select: { id: true, title: true } },
      },
    }),
    prisma.effortComment.findMany({
      where: { userId: targetUserId },
      orderBy: { createdAt: "desc" },
      take: 150,
      include: {
        taskLog: {
          select: {
            id: true,
            logDate: true,
            periodKey: true,
            task: {
              select: {
                id: true,
                title: true,
                parentTask: { select: { title: true } },
              },
            },
          },
        },
        workLog: {
          select: {
            id: true,
            request: {
              select: {
                id: true,
                number: true,
                title: true,
                assetTag: true,
                assetName: true,
              },
            },
          },
        },
      },
    }),
    prisma.requestEvent.findMany({
      where: { userId: targetUserId },
      orderBy: { createdAt: "desc" },
      take: 150,
      include: {
        request: {
          select: {
            id: true,
            number: true,
            title: true,
            status: true,
            assetTag: true,
            assetName: true,
            appName: true,
          },
        },
      },
    }),
  ]);

  if (!targetUser) {
    return NextResponse.json({ error: "user_not_found" }, { status: 404 });
  }

  // Check which task log IDs still exist so deleted/cleared logs fall back to the Task page.
  const logIds = [
    ...new Set(taskEvents.map((e) => e.logId).filter((id): id is string => Boolean(id))),
  ];
  const existingLogs = logIds.length
    ? await prisma.recurringTaskLog.findMany({
        where: { id: { in: logIds } },
        select: { id: true },
      })
    : [];
  const existingLogSet = new Set(existingLogs.map((l) => l.id));

  const tasksWithCreatedEvent = new Set(
    taskEvents.filter((e) => e.type === "TASK_CREATED").map((e) => e.taskId)
  );

  const allItems: ActivityItem[] = [];

  for (const e of taskEvents) {
    const mapped = mapTaskLogEvent(e.type);
    const hasLiveLog = Boolean(e.logId && existingLogSet.has(e.logId));
    const isTaskLevel = e.type === "TASK_CREATED" || e.type === "TASK_UPDATED" || e.type === "ASSIGNEES";
    const href =
      !isTaskLevel && hasLiveLog
        ? `/tasks/effort/${e.logId}?source=TASK`
        : `/tasks/${e.taskId}`;

    allItems.push({
      id: `te:${e.id}`,
      category: mapped.category,
      action: mapped.action,
      actionLabel: mapped.label,
      title: taskDisplayTitle(e.task),
      message: e.message,
      minutes: e.minutes,
      href,
      secondaryHref: !isTaskLevel && hasLiveLog ? `/tasks/${e.taskId}` : null,
      secondaryLabel: !isTaskLevel && hasLiveLog ? "View Task" : null,
      createdAt: e.createdAt.toISOString(),
    });
  }

  // Backfill TASK_CREATED items for older tasks created before event logging was added.
  for (const t of createdTasks) {
    if (tasksWithCreatedEvent.has(t.id)) continue;
    allItems.push({
      id: `tc:${t.id}`,
      category: "TASK",
      action: "TASK_CREATED",
      actionLabel: "Task created",
      title: taskDisplayTitle(t),
      message: t.parentTask
        ? `Created sub-task "${t.title}" under "${t.parentTask.title}"`
        : `Created main task "${t.title}"`,
      href: `/tasks/${t.id}`,
      createdAt: t.createdAt.toISOString(),
    });
  }

  for (const c of effortComments) {
    if (c.taskLogId && c.taskLog) {
      allItems.push({
        id: `ec:${c.id}`,
        category: "COMMENT",
        action: "EFFORT_COMMENT",
        actionLabel: "Effort comment",
        title: taskDisplayTitle(c.taskLog.task),
        message: c.body,
        href: `/tasks/effort/${c.taskLogId}?source=TASK`,
        secondaryHref: `/tasks/${c.taskLog.task.id}`,
        secondaryLabel: "View Task",
        createdAt: c.createdAt.toISOString(),
      });
    } else if (c.workLogId && c.workLog) {
      const req = c.workLog.request;
      allItems.push({
        id: `ec:${c.id}`,
        category: "COMMENT",
        action: "EFFORT_COMMENT",
        actionLabel: "Effort comment",
        title: `${fmtRequestNumber(req.number)} — ${req.title}`,
        message: c.body,
        assetTag: req.assetTag,
        assetName: req.assetName,
        href: `/tasks/effort/${c.workLogId}?source=REQUEST`,
        secondaryHref: `/requests/${req.id}`,
        secondaryLabel: "Open Request",
        createdAt: c.createdAt.toISOString(),
      });
    }
  }

  for (const e of requestEvents) {
    const mapped = mapRequestEvent(e.type);
    const req = e.request;
    allItems.push({
      id: `re:${e.id}`,
      category: mapped.category,
      action: mapped.action,
      actionLabel: mapped.label,
      title: `${fmtRequestNumber(req.number)} — ${req.title}`,
      message: e.message,
      minutes: e.minutesWorked,
      assetTag: req.assetTag,
      assetName: req.assetName,
      href: `/requests/${req.id}`,
      createdAt: e.createdAt.toISOString(),
    });
  }

  allItems.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const counts = {
    all: allItems.length,
    TASK: 0,
    EFFORT: 0,
    COMMENT: 0,
    REQUEST: 0,
  };
  for (const item of allItems) {
    counts[item.category] += 1;
  }

  const filtered = allItems.filter((item) => {
    if (
      categoryFilter &&
      ["TASK", "EFFORT", "COMMENT", "REQUEST"].includes(categoryFilter) &&
      item.category !== categoryFilter
    ) {
      return false;
    }
    if (q) {
      const hay = `${item.title} ${item.message} ${item.actionLabel} ${item.assetTag ?? ""} ${item.assetName ?? ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return NextResponse.json({
    items: filtered.slice(0, limit),
    counts,
    user: targetUser,
  });
}

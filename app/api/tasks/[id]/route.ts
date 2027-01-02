import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sessionUser } from "@/lib/requests";
import { periodKeyFor, istDateFromString, logTaskEvent, type TaskSchedule } from "@/lib/tasks";

export const dynamic = "force-dynamic";

type RouteCtx = { params: Promise<{ id: string }> };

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

// PATCH /api/tasks/[id] — creator or ADMIN updates schedule / assignees / active.
export async function PATCH(request: NextRequest, ctx: RouteCtx) {
  const me = await sessionUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;

  const task = await prisma.recurringTask.findUnique({ where: { id } });
  if (!task) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (task.userId !== me.id && me.role !== "ADMIN") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  const data: any = {};
  if (typeof body.title === "string" && body.title.trim()) data.title = body.title.trim();
  if (typeof body.description === "string") data.description = body.description.trim() || null;
  if (typeof body.reminderEnabled === "boolean") data.reminderEnabled = body.reminderEnabled;
  if (typeof body.excludeFromWorkHours === "boolean") data.excludeFromWorkHours = body.excludeFromWorkHours;
  if (typeof body.isEvent === "boolean") {
    data.isEvent = body.isEvent;
    if (body.isEvent) data.excludeFromWorkHours = true;
  }
  if (typeof body.active === "boolean") data.active = body.active;
  if (typeof body.reminderTime === "string") {
    data.reminderTime = /^\d{2}:\d{2}$/.test(body.reminderTime) ? body.reminderTime : null;
  }

  // Optional 2-level hierarchy update: Main Task → Sub-task only.
  if (Object.prototype.hasOwnProperty.call(body, "parentTaskId")) {
    const rawParentId =
      body.parentTaskId === null || body.parentTaskId === undefined
        ? ""
        : String(body.parentTaskId).trim();
    if (!rawParentId) {
      data.parentTaskId = null;
    } else {
      if (rawParentId === id) {
        return NextResponse.json({ error: "invalid_parent" }, { status: 400 });
      }
      const targetParent = await prisma.recurringTask.findUnique({
        where: { id: rawParentId },
        include: { assignees: { select: { userId: true } } },
      });
      if (!targetParent) {
        return NextResponse.json({ error: "parent_not_found" }, { status: 404 });
      }
      if (targetParent.parentTaskId !== null) {
        return NextResponse.json(
          {
            error: "max_two_levels",
            detail: "Sub-tasks cannot have further sub-tasks (only 2 levels allowed).",
          },
          { status: 400 }
        );
      }
      const subCount = await prisma.recurringTask.count({ where: { parentTaskId: id } });
      if (subCount > 0) {
        return NextResponse.json(
          {
            error: "has_subtasks",
            detail: "Cannot make a main task with sub-tasks into a sub-task.",
          },
          { status: 400 }
        );
      }
      data.parentTaskId = targetParent.id;
    }
  }

  // Schedule changes — recompute the fields for the (possibly new) recurrence.
  if (body.recurrence && RECURRENCES.includes(body.recurrence)) {
    const r = body.recurrence;
    data.recurrence = r;
    data.weekday = r === "WEEKLY" ? Number(body.weekday ?? 1) : null;
    data.dayOfMonth = ["MONTHLY", "QUARTERLY", "HALF_YEARLY", "YEARLY"].includes(r)
      ? Number(body.dayOfMonth ?? 1)
      : null;
    data.monthOfYear = r === "YEARLY" ? Number(body.monthOfYear ?? 1) : null;
    data.anchorMonth =
      r === "QUARTERLY" || r === "HALF_YEARLY" ? Number(body.anchorMonth ?? new Date().getUTCMonth() + 1) : null;
    const rawSpec = typeof body.specificDate === "string" ? body.specificDate.trim() : "";
    if (r === "ONE_TIME" || r === "OPEN") {
      if (rawSpec) {
        data.specificDate = istDateFromString(rawSpec);
        if (!data.specificDate) {
          return NextResponse.json({ error: "bad_specific_date" }, { status: 400 });
        }
      } else {
        data.specificDate = null;
      }
    } else {
      data.specificDate = null;
    }
  } else {
    // Same recurrence — allow tweaking the relevant knobs.
    if (task.recurrence === "WEEKLY" && body.weekday !== undefined) {
      const w = Number(body.weekday);
      if (Number.isInteger(w) && w >= 0 && w <= 6) data.weekday = w;
    }
    if (["MONTHLY", "QUARTERLY", "HALF_YEARLY", "YEARLY"].includes(task.recurrence) && body.dayOfMonth !== undefined) {
      const d = Number(body.dayOfMonth);
      if (Number.isInteger(d) && d >= 1 && d <= 31) data.dayOfMonth = d;
    }
    if (task.recurrence === "YEARLY" && body.monthOfYear !== undefined) {
      const m = Number(body.monthOfYear);
      if (Number.isInteger(m) && m >= 1 && m <= 12) data.monthOfYear = m;
    }
    if ((task.recurrence === "QUARTERLY" || task.recurrence === "HALF_YEARLY") && body.anchorMonth !== undefined) {
      const m = Number(body.anchorMonth);
      if (Number.isInteger(m) && m >= 1 && m <= 12) data.anchorMonth = m;
    }
    if ((task.recurrence === "ONE_TIME" || task.recurrence === "OPEN") && body.specificDate !== undefined) {
      const rawSpec = typeof body.specificDate === "string" ? body.specificDate.trim() : "";
      if (!rawSpec) {
        data.specificDate = null;
      } else {
        const d = istDateFromString(rawSpec);
        if (!d) return NextResponse.json({ error: "bad_specific_date" }, { status: 400 });
        data.specificDate = d;
      }
    }
  }

  // Replace the assignee list when provided.
  let replaceAssignees: { userId: string }[] | null = null;
  if (Array.isArray(body.assigneeIds)) {
    const ids = [
      ...new Set(
        (body.assigneeIds as unknown[])
          .map((x) => String(x))
          .filter((x) => x && x !== me.id)
      ),
    ];
    const found = ids.length
      ? await prisma.appUser.findMany({ where: { id: { in: ids } }, select: { id: true } })
      : [];
    replaceAssignees = found.map((u) => ({ userId: u.id }));
  }

  let replaceViewers: { userId: string }[] | null = null;
  if (Array.isArray(body.viewerIds)) {
    const vIds = [
      ...new Set(
        (body.viewerIds as unknown[])
          .map((x) => String(x))
          .filter((x) => x && x !== me.id)
      ),
    ];
    const foundViewers = vIds.length
      ? await prisma.appUser.findMany({ where: { id: { in: vIds } }, select: { id: true } })
      : [];
    replaceViewers = foundViewers.map((u) => ({ userId: u.id }));
  }

  let replaceRequesters: { userId: string }[] | null = null;
  if (Array.isArray(body.requesterIds)) {
    const rIds = [...new Set((body.requesterIds as unknown[]).map((x) => String(x)).filter(Boolean))];
    const foundRequesters = rIds.length
      ? await prisma.appUser.findMany({ where: { id: { in: rIds } }, select: { id: true } })
      : [];
    replaceRequesters = foundRequesters.map((u) => ({ userId: u.id }));
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (replaceRequesters) {
      await tx.taskRequester.deleteMany({ where: { taskId: id } });
      if (replaceRequesters.length) {
        await tx.taskRequester.createMany({
          data: replaceRequesters.map((r) => ({ taskId: id, userId: r.userId })),
          skipDuplicates: true,
        });
      }
    }
    if (replaceViewers) {
      await tx.taskViewer.deleteMany({ where: { taskId: id } });
      if (replaceViewers.length) {
        await tx.taskViewer.createMany({
          data: replaceViewers.map((v) => ({ taskId: id, userId: v.userId })),
          skipDuplicates: true,
        });
      }
    }
    if (replaceAssignees) {
      await tx.taskAssignee.deleteMany({ where: { taskId: id } });
      if (replaceAssignees.length) {
        await tx.taskAssignee.createMany({
          data: replaceAssignees.map((a) => ({ taskId: id, userId: a.userId })),
          skipDuplicates: true,
        });
      }
      // Re-seed the current period for anyone newly added (and keep existing).
      const schedule: TaskSchedule = {
        recurrence: (data.recurrence as any) ?? task.recurrence,
        weekday: (data.weekday as any) ?? task.weekday,
        dayOfMonth: (data.dayOfMonth as any) ?? task.dayOfMonth,
        monthOfYear: (data.monthOfYear as any) ?? task.monthOfYear,
        anchorMonth: (data.anchorMonth as any) ?? task.anchorMonth,
        specificDate: (data.specificDate as any) ?? task.specificDate,
      };
      const key = periodKeyFor(schedule);
      const dueIds = replaceAssignees.length
        ? replaceAssignees.map((a) => a.userId)
        : [task.userId];
      for (const uid of dueIds) {
        await tx.recurringTaskLog.upsert({
          where: { taskId_periodKey_userId: { taskId: id, periodKey: key, userId: uid } },
          update: {},
          create: { taskId: id, userId: uid, periodKey: key, status: "PENDING" },
        });
      }
    }
    return tx.recurringTask.update({
      where: { id },
      data,
      include: {
        user: { select: { id: true, username: true, name: true } },
        parentTask: { select: { id: true, title: true } },
        assignees: { include: { user: { select: { id: true, username: true, name: true } } } },
        viewers: { include: { user: { select: { id: true, username: true, name: true } } } },
        requesters: { include: { user: { select: { id: true, username: true, name: true } } } },
        logs: {
          orderBy: { periodKey: "desc" },
          take: 60,
          include: { user: { select: { id: true, username: true, name: true } } },
        },
      },
    });
  });

  const changes: string[] = [];
  if (data.title !== undefined && data.title !== task.title) changes.push("title");
  if (data.description !== undefined && data.description !== task.description) changes.push("description");
  if (data.recurrence !== undefined && data.recurrence !== task.recurrence) changes.push("schedule");
  else if (
    (data.weekday !== undefined && data.weekday !== task.weekday) ||
    (data.dayOfMonth !== undefined && data.dayOfMonth !== task.dayOfMonth) ||
    (data.monthOfYear !== undefined && data.monthOfYear !== task.monthOfYear) ||
    (data.anchorMonth !== undefined && data.anchorMonth !== task.anchorMonth) ||
    (data.specificDate !== undefined)
  ) {
    changes.push("schedule");
  }
  if (Object.prototype.hasOwnProperty.call(data, "parentTaskId") && data.parentTaskId !== task.parentTaskId) {
    changes.push("parent task");
  }
  if (replaceAssignees) changes.push("assignees");
  if (replaceViewers) changes.push("viewers");
  if (replaceRequesters) changes.push("requesters");
  if (data.active !== undefined && data.active !== task.active) {
    changes.push(data.active ? "reopened/resumed" : "paused/closed");
  }
  if (data.excludeFromWorkHours !== undefined && data.excludeFromWorkHours !== task.excludeFromWorkHours) {
    changes.push("non-work/break flag");
  }
  if (data.reminderEnabled !== undefined && data.reminderEnabled !== task.reminderEnabled) {
    changes.push("reminder");
  } else if (data.reminderTime !== undefined && data.reminderTime !== task.reminderTime) {
    changes.push("reminder time");
  }

  await logTaskEvent({
    taskId: updated.id,
    userId: me.id,
    type: "TASK_UPDATED",
    message: changes.length
      ? `Updated task "${updated.title}" (${changes.join(", ")})`
      : `Updated task "${updated.title}"`,
  });

  return NextResponse.json({ task: updated });
}

// DELETE /api/tasks/[id] — soft-deactivate (or hard-delete when ?hard=1).
export async function DELETE(request: NextRequest, ctx: RouteCtx) {
  const me = await sessionUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;

  const task = await prisma.recurringTask.findUnique({ where: { id } });
  if (!task) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (task.userId !== me.id && me.role !== "ADMIN") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const hard = request.nextUrl.searchParams.get("hard") === "1";
  if (hard) {
    await prisma.recurringTask.delete({ where: { id } });
    return NextResponse.json({ ok: true, deleted: true });
  }
  await prisma.recurringTask.update({ where: { id }, data: { active: false } });
  await logTaskEvent({
    taskId: task.id,
    userId: me.id,
    type: "TASK_UPDATED",
    message: `Paused / closed task "${task.title}"`,
  });
  return NextResponse.json({ ok: true, deactivated: true });
}

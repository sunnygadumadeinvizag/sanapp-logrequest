import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { fmtRequestNumber, sessionUser } from "@/lib/requests";
import {
  canAccessEffort,
  notifyEffortComment,
  resolveEffortAudience,
  type EffortSource,
} from "@/lib/effort-notify";
import { istDateFromString, istDateKey, recurrenceLabel } from "@/lib/tasks";
import { normalizeEffortBreakdown } from "@/lib/effort-breakdown";

export const dynamic = "force-dynamic";

type RouteCtx = { params: Promise<{ id: string }> };

function parseSource(raw: string | null): EffortSource | null {
  if (raw === "REQUEST") return "REQUEST";
  if (raw === "TASK") return "TASK";
  return null;
}

function workLogSlot(startedAt: Date, endedAt: Date | null): { date: string; startMin: number; endMin: number } {
  const date = istDateKey(endedAt ?? startedAt);
  const dayStart = istDateFromString(date);
  if (!dayStart) return { date, startMin: 0, endMin: 0 };
  const dayMs = dayStart.getTime();
  const effEnd = endedAt ?? new Date();
  const startMin = Math.max(0, Math.min(1425, Math.floor((startedAt.getTime() - dayMs) / 60000)));
  const endMin = Math.max(Math.min(1440, startMin + 1), Math.min(1440, Math.ceil((effEnd.getTime() - dayMs) / 60000)));
  return { date, startMin, endMin };
}

/**
 * GET /api/tasks/effort/[id]?source=TASK|REQUEST
 * Full effort details including viewer list, attachments, and comment thread.
 */
export async function GET(request: NextRequest, ctx: RouteCtx) {
  const me = await sessionUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;

  const url = new URL(request.url);
  const source = parseSource(url.searchParams.get("source"));
  if (!source) return NextResponse.json({ error: "invalid_source" }, { status: 400 });

  const allowed = await canAccessEffort(source, id, me);
  if (!allowed) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  if (source === "REQUEST") {
    const wl = await prisma.workLog.findUnique({
      where: { id },
      include: {
        poc: { select: { id: true, username: true, name: true, primaryRole: true } },
        requestedByUser: { select: { id: true, username: true, name: true } },
        request: {
          select: {
            id: true,
            number: true,
            title: true,
            status: true,
            category: { select: { name: true } },
          },
        },
        viewers: { include: { user: { select: { id: true, username: true, name: true } } } },
        comments: {
          orderBy: { createdAt: "asc" },
          include: { user: { select: { id: true, username: true, name: true } } },
        },
      },
    });
    if (!wl) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const slot = workLogSlot(wl.startedAt, wl.endedAt);

    return NextResponse.json({
      effort: {
        id: wl.id,
        source: "REQUEST" as const,
        targetId: wl.request.id,
        targetHref: `/requests/${wl.request.id}`,
        title: wl.request.title,
        subtitle: `${fmtRequestNumber(wl.request.number)} · ${wl.request.category.name}`,
        requestNumber: wl.request.number,
        status: wl.request.status,
        worker: wl.poc,
        date: slot.date,
        startMin: slot.startMin,
        endMin: slot.endMin,
        actualMinutes: wl.minutes,
        note: wl.note,
        location: wl.location,
        inCampus: wl.inCampus,
        onLeave: wl.onLeave,
        beyondHoursOffice: wl.beyondHoursOffice,
        beyondHoursHome: wl.beyondHoursHome,
        onHoliday: wl.onHoliday,
        effortBreakdown: normalizeEffortBreakdown(
          wl.effortBreakdown,
          wl,
          wl.minutes,
          slot.startMin,
          slot.endMin
        ),
        excludeFromWorkHours: false,
        requestedByUser: wl.requestedByUser,
        viewers: wl.viewers.map((v) => v.user),
        attachments: [],
        createdAt: wl.createdAt.toISOString(),
        comments: wl.comments.map((c) => ({
          id: c.id,
          body: c.body,
          createdAt: c.createdAt.toISOString(),
          user: c.user,
        })),
      },
    });
  }

  const tl = await prisma.recurringTaskLog.findUnique({
    where: { id },
    include: {
      user: { select: { id: true, username: true, name: true, primaryRole: true } },
      requestedByUser: { select: { id: true, username: true, name: true } },
      task: { select: { id: true, title: true, recurrence: true, excludeFromWorkHours: true } },
      viewers: { include: { user: { select: { id: true, username: true, name: true } } } },
      attachments: { select: { id: true, name: true, size: true, mime: true } },
      comments: {
        orderBy: { createdAt: "asc" },
        include: { user: { select: { id: true, username: true, name: true } } },
      },
    },
  });
  if (!tl) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const date = tl.logDate ? istDateKey(tl.logDate) : tl.periodKey.split("#")[0];
  return NextResponse.json({
    effort: {
      id: tl.id,
      source: "TASK" as const,
      targetId: tl.task.id,
      targetHref: `/tasks/${tl.task.id}`,
      title: tl.task.title,
      subtitle: recurrenceLabel(tl.task.recurrence),
      status: tl.status,
      worker: tl.user,
      date,
      startMin: tl.startMin,
      endMin: tl.endMin,
      actualMinutes: tl.minutes,
      note: tl.note,
      location: null,
      inCampus: null,
      onLeave: tl.onLeave,
      beyondHoursOffice: tl.beyondHoursOffice,
      beyondHoursHome: tl.beyondHoursHome,
      onHoliday: tl.onHoliday,
      effortBreakdown: normalizeEffortBreakdown(
        tl.effortBreakdown,
        tl,
        tl.minutes,
        tl.startMin,
        tl.endMin
      ),
      excludeFromWorkHours: tl.task.excludeFromWorkHours,
      requestedByUser: tl.requestedByUser,
      viewers: tl.viewers.map((v) => v.user),
      attachments: tl.attachments,
      createdAt: tl.createdAt.toISOString(),
      comments: tl.comments.map((c) => ({
        id: c.id,
        body: c.body,
        createdAt: c.createdAt.toISOString(),
        user: c.user,
      })),
    },
  });
}

/**
 * POST /api/tasks/effort/[id]?source=TASK|REQUEST
 * Post a comment/response on an effort entry and notify worker + viewers.
 */
export async function POST(request: NextRequest, ctx: RouteCtx) {
  const me = await sessionUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;

  const url = new URL(request.url);
  const source = parseSource(url.searchParams.get("source"));
  if (!source) return NextResponse.json({ error: "invalid_source" }, { status: 400 });

  const allowed = await canAccessEffort(source, id, me);
  if (!allowed) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  let bodyObj: Record<string, unknown>;
  try {
    bodyObj = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  const text = typeof bodyObj.body === "string" ? bodyObj.body.trim() : "";
  if (!text) return NextResponse.json({ error: "comment_required" }, { status: 400 });

  if (source === "REQUEST") {
    const wl = await prisma.workLog.findUnique({
      where: { id },
      include: {
        request: { select: { number: true, title: true } },
        comments: { select: { userId: true } },
      },
    });
    if (!wl) return NextResponse.json({ error: "not_found" }, { status: 404 });

    const comment = await prisma.effortComment.create({
      data: { workLogId: id, userId: me.id, body: text },
      include: { user: { select: { id: true, username: true, name: true } } },
    });

    const date = istDateKey(wl.endedAt ?? wl.startedAt);
    void resolveEffortAudience("REQUEST", id)
      .then(({ workerId, audienceIds }) => {
        const recipients = [
          ...(workerId ? [workerId] : []),
          ...audienceIds,
          ...wl.comments.map((c) => c.userId),
        ];
        return notifyEffortComment({
          source: "REQUEST",
          id,
          title: `${fmtRequestNumber(wl.request.number)} — ${wl.request.title}`,
          date,
          author: { id: me.id, name: me.name },
          commentBody: text,
          recipientUserIds: recipients,
        });
      })
      .catch((e) => console.error("notifyEffortComment (REQUEST) failed:", e));

    return NextResponse.json(
      {
        comment: {
          id: comment.id,
          body: comment.body,
          createdAt: comment.createdAt.toISOString(),
          user: comment.user,
        },
      },
      { status: 201 }
    );
  }

  const tl = await prisma.recurringTaskLog.findUnique({
    where: { id },
    include: {
      task: { select: { title: true } },
      comments: { select: { userId: true } },
    },
  });
  if (!tl) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const comment = await prisma.effortComment.create({
    data: { taskLogId: id, userId: me.id, body: text },
    include: { user: { select: { id: true, username: true, name: true } } },
  });

  const date = tl.logDate ? istDateKey(tl.logDate) : tl.periodKey.split("#")[0];
  void resolveEffortAudience("TASK", id)
    .then(({ workerId, audienceIds }) => {
      const recipients = [
        ...(workerId ? [workerId] : []),
        ...audienceIds,
        ...tl.comments.map((c) => c.userId),
      ];
      return notifyEffortComment({
        source: "TASK",
        id,
        title: tl.task.title,
        date,
        author: { id: me.id, name: me.name },
        commentBody: text,
        recipientUserIds: recipients,
      });
    })
    .catch((e) => console.error("notifyEffortComment (TASK) failed:", e));

  return NextResponse.json(
    {
      comment: {
        id: comment.id,
        body: comment.body,
        createdAt: comment.createdAt.toISOString(),
        user: comment.user,
      },
    },
    { status: 201 }
  );
}

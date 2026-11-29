import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sessionUser, notify, fmtRequestNumber } from "@/lib/requests";
import { canSuperviseRequest, notifySupervisors } from "@/lib/supervision";

export const dynamic = "force-dynamic";

type RouteCtx = { params: Promise<{ id: string }> };

// POST /api/requests/[id]/comments — add a comment; other participants and
// supervisors get a notification, and the comment starts unread for them.
export async function POST(request: NextRequest, ctx: RouteCtx) {
  const me = await sessionUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  const text = String(body.body ?? "").trim();
  if (!text) return NextResponse.json({ error: "empty_comment" }, { status: 400 });

  const r = await prisma.request.findUnique({
    where: { id },
    include: { workers: { select: { userId: true } } },
  });
  if (!r) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const isWorker = r.workers.some((w) => w.userId === me.id);
  const isSupervisor = await canSuperviseRequest(me, r);
  const canView =
    me.role === "ADMIN" ||
    me.role === "POC" ||
    r.requestedById === me.id ||
    r.requestedForId === me.id ||
    r.assignedPocId === me.id ||
    isWorker ||
    isSupervisor;
  if (!canView) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const comment = await prisma.requestComment.create({
    data: {
      requestId: id,
      userId: me.id,
      body: text,
      reads: { create: [{ userId: me.id }] }, // author has read it
    },
    include: {
      user: { select: { id: true, username: true, name: true } },
    },
  });

  await prisma.requestEvent.create({
    data: {
      requestId: id,
      userId: me.id,
      type: "COMMENT",
      message: isSupervisor ? "Added a supervisor comment" : "Added a comment",
    },
  });

  // Notify participants (requester + assignee + extra workers), not the author.
  const participants = [
    r.requestedById,
    r.requestedForId,
    r.assignedPocId,
    ...r.workers.map((w) => w.userId),
  ].filter((u): u is string => !!u && u !== me.id);
  await notify(
    participants,
    "COMMENT",
    `New comment on ${fmtRequestNumber(r.number)}`,
    `${me.name}: ${text.slice(0, 120)}`,
    id
  );

  // Also notify any supervisors monitoring this request's people.
  await notifySupervisors(
    [r.requestedById, r.requestedForId, r.assignedPocId ?? "", ...r.workers.map((w) => w.userId)],
    [me.id, ...participants],
    `Comment on ${fmtRequestNumber(r.number)}`,
    `${me.name}: ${text.slice(0, 120)}`,
    id
  );

  return NextResponse.json(
    {
      comment: {
        id: comment.id,
        body: comment.body,
        readByMe: true,
        user: comment.user,
        createdAt: comment.createdAt.toISOString(),
      },
    },
    { status: 201 }
  );
}

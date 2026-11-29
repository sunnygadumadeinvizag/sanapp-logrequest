import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sessionUser } from "@/lib/requests";

export const dynamic = "force-dynamic";

// DELETE /api/supervision/[id] — deactivate a supervision rule (subject user, creator, or ADMIN).
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await sessionUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id } = await params;
  const rule = await prisma.workSupervision.findUnique({ where: { id } });
  if (!rule) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const canRemove =
    me.role === "ADMIN" || rule.subjectUserId === me.id || rule.assignedById === me.id;
  if (!canRemove) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  await prisma.workSupervision.update({ where: { id }, data: { active: false } });
  return NextResponse.json({ ok: true });
}

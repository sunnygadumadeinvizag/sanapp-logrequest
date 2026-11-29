import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sessionUser, notify } from "@/lib/requests";
import { listSsoUsers } from "@/lib/auth";
import { PRIMARY_ROLE_LABELS } from "@/lib/labels";

export const dynamic = "force-dynamic";

const ALLOWED_ROLES = new Set([
  "STAFF_TEACHING",
  "STAFF_NON_TEACHING",
  "STUDENT",
  "SCHOLAR",
  "GUEST",
]);

async function ensureLocalUserByUsername(username: string) {
  const existing = await prisma.appUser.findUnique({ where: { username } });
  if (existing) return existing;
  const sso = (await listSsoUsers()).find((u) => u.username === username);
  if (!sso) return null;
  return prisma.appUser.create({
    data: {
      ssoUserId: sso.id,
      username: sso.username,
      name: sso.name,
      email: sso.email,
      primaryRole: sso.primaryRole,
      role: "USER",
    },
  });
}

// GET /api/supervision — list rules configuring who supervises me, who I supervise,
// and (for ADMIN) all active supervision rules.
export async function GET() {
  const me = await sessionUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const orSupervisedByMe: Record<string, unknown>[] = [{ supervisorUserId: me.id }];
  if (me.primaryRole) orSupervisedByMe.push({ supervisorRole: me.primaryRole });

  const includeRule = {
    subjectUser: { select: { id: true, username: true, name: true, primaryRole: true, role: true } },
    supervisorUser: { select: { id: true, username: true, name: true, primaryRole: true, role: true } },
    assignedBy: { select: { id: true, username: true, name: true } },
  };

  const [mySupervisors, iSupervise, allRules] = await Promise.all([
    prisma.workSupervision.findMany({
      where: { active: true, subjectUserId: me.id },
      include: includeRule,
      orderBy: { createdAt: "desc" },
    }),
    prisma.workSupervision.findMany({
      where: { active: true, OR: orSupervisedByMe, subjectUserId: { not: me.id } },
      include: includeRule,
      orderBy: { createdAt: "desc" },
    }),
    me.role === "ADMIN"
      ? prisma.workSupervision.findMany({
          where: { active: true },
          include: includeRule,
          orderBy: { createdAt: "desc" },
        })
      : Promise.resolve([]),
  ]);

  const serialize = (r: (typeof mySupervisors)[number]) => ({
    id: r.id,
    subjectUser: r.subjectUser,
    supervisorUser: r.supervisorUser,
    supervisorRole: r.supervisorRole,
    assignedBy: r.assignedBy,
    note: r.note,
    createdAt: r.createdAt.toISOString(),
  });

  return NextResponse.json({
    mySupervisors: mySupervisors.map(serialize),
    iSupervise: iSupervise.map(serialize),
    allRules: allRules.map(serialize),
  });
}

// POST /api/supervision — delegate supervision of own work (any user) or
// assign supervision for any user (ADMIN only). Supports one/multiple specific
// usernames OR a designation (supervisorRole).
export async function POST(request: NextRequest) {
  const me = await sessionUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  const subjectUsernameRaw =
    typeof body.subjectUsername === "string" ? body.subjectUsername.trim() : "";
  const isTargetOther = Boolean(subjectUsernameRaw && subjectUsernameRaw !== me.username);
  if (isTargetOther && me.role !== "ADMIN") {
    return NextResponse.json({ error: "forbidden_admin_only" }, { status: 403 });
  }

  const subjectUser = isTargetOther
    ? await ensureLocalUserByUsername(subjectUsernameRaw)
    : me;
  if (!subjectUser) {
    return NextResponse.json({ error: "subject_user_not_found" }, { status: 404 });
  }

  const rawUsernames: string[] = [];
  if (Array.isArray(body.supervisorUsernames)) {
    for (const u of body.supervisorUsernames) {
      if (typeof u === "string" && u.trim()) rawUsernames.push(u.trim());
    }
  } else if (typeof body.supervisorUsername === "string" && body.supervisorUsername.trim()) {
    rawUsernames.push(body.supervisorUsername.trim());
  }

  const supervisorRole =
    typeof body.supervisorRole === "string" && body.supervisorRole.trim()
      ? body.supervisorRole.trim().toUpperCase()
      : null;
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 300) || null : null;

  if (rawUsernames.length === 0 && !supervisorRole) {
    return NextResponse.json({ error: "choose_supervisor_user_or_designation" }, { status: 400 });
  }
  if (supervisorRole && !ALLOWED_ROLES.has(supervisorRole)) {
    return NextResponse.json({ error: "invalid_designation" }, { status: 400 });
  }

  const createdIds: string[] = [];
  const supervisorNotifyIds: string[] = [];

  for (const uname of [...new Set(rawUsernames)]) {
    if (uname === subjectUser.username) continue;
    const supUser = await ensureLocalUserByUsername(uname);
    if (!supUser) {
      return NextResponse.json({ error: `supervisor_not_found: ${uname}` }, { status: 404 });
    }
    const existing = await prisma.workSupervision.findFirst({
      where: {
        active: true,
        subjectUserId: subjectUser.id,
        supervisorUserId: supUser.id,
      },
    });
    if (!existing) {
      const created = await prisma.workSupervision.create({
        data: {
          subjectUserId: subjectUser.id,
          supervisorUserId: supUser.id,
          assignedById: me.id,
          note,
        },
      });
      createdIds.push(created.id);
      if (supUser.id !== me.id) supervisorNotifyIds.push(supUser.id);
    }
  }

  if (supervisorRole) {
    const existingRoleRule = await prisma.workSupervision.findFirst({
      where: {
        active: true,
        subjectUserId: subjectUser.id,
        supervisorRole,
      },
    });
    if (!existingRoleRule) {
      const created = await prisma.workSupervision.create({
        data: {
          subjectUserId: subjectUser.id,
          supervisorRole,
          assignedById: me.id,
          note,
        },
      });
      createdIds.push(created.id);
      const roleUsers = await prisma.appUser.findMany({
        where: { primaryRole: supervisorRole, id: { notIn: [subjectUser.id, me.id] } },
        select: { id: true },
      });
      for (const u of roleUsers) supervisorNotifyIds.push(u.id);
    }
  }

  if (supervisorNotifyIds.length > 0) {
    await notify(
      supervisorNotifyIds,
      "SUPERVISION",
      "Work supervision assigned",
      `${me.name} enabled you to monitor and comment on ${subjectUser.name}'s work${
        supervisorRole ? ` (${PRIMARY_ROLE_LABELS[supervisorRole] ?? supervisorRole})` : ""
      }.`
    );
  }
  if (isTargetOther && subjectUser.id !== me.id) {
    await notify(
      [subjectUser.id],
      "SUPERVISION",
      "Supervisor added to your work",
      `${me.name} configured work supervision for your requests.`
    );
  }

  return NextResponse.json({ ok: true, created: createdIds.length }, { status: 201 });
}

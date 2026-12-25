import { currentUser } from "@/lib/auth";
import { canAccessEffort, type EffortSource } from "@/lib/effort-notify";
import { prisma } from "@/lib/prisma";
import { fmtRequestNumber } from "@/lib/requests";
import { istDateFromString, istDateKey, recurrenceLabel } from "@/lib/tasks";
import { normalizeEffortBreakdown } from "@/lib/effort-breakdown";
import { AppShell } from "@app/components/AppShell";
import { Breadcrumb } from "sanapp-common-ui";
import { EffortDetailClient, type EffortDetailData } from "@app/components/EffortDetailClient";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ source?: string }>;
};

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

export default async function EffortDetailPage({ params, searchParams }: PageProps) {
  const me = await currentUser();
  if (!me) {
    return (
      <AppShell
        me={{ sub: "", username: "", name: "", email: "", role: "USER", primaryRole: "" }}
        active="tasks"
        sidebarItems={[]}
      >
        <p className="iipe-page-sub">Session not found.</p>
      </AppShell>
    );
  }

  const session = {
    sub: me.ssoUserId ?? "",
    username: me.username,
    name: me.name,
    email: me.email ?? "",
    role: me.role,
    primaryRole: me.primaryRole ?? "",
  };

  const { id } = await params;
  const sp = await searchParams;
  let source: EffortSource | null =
    sp.source === "REQUEST" ? "REQUEST" : sp.source === "TASK" ? "TASK" : null;

  if (!source) {
    const taskLogExists = await prisma.recurringTaskLog.findUnique({ where: { id }, select: { id: true } });
    source = taskLogExists ? "TASK" : "REQUEST";
  }

  const allowed = await canAccessEffort(source, id, me);
  if (!allowed) {
    return (
      <AppShell me={session} active="tasks" sidebarItems={[]}>
        <div className="mb-3">
          <Breadcrumb
            items={[
              { label: "Dashboard", href: "/" },
              { label: "My Tasks", href: "/tasks" },
              { label: "Effort Detail" },
            ]}
          />
        </div>
        <div className="rounded-lg border bg-card p-6">
          <h1 className="text-lg font-semibold">Access Restricted</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            You do not have permission to view this effort entry, or it has been removed.
          </p>
        </div>
      </AppShell>
    );
  }

  let initialEffort: EffortDetailData | null = null;

  if (source === "REQUEST") {
    const wl = await prisma.workLog.findUnique({
      where: { id },
      include: {
        poc: { select: { id: true, username: true, name: true } },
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
    if (wl) {
      const slot = workLogSlot(wl.startedAt, wl.endedAt);
      initialEffort = {
        id: wl.id,
        source: "REQUEST",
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
      };
    }
  } else {
    const tl = await prisma.recurringTaskLog.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, username: true, name: true } },
        requestedByUser: { select: { id: true, username: true, name: true } },
        task: { select: { id: true, title: true, recurrence: true, excludeFromWorkHours: true } },
        viewers: { include: { user: { select: { id: true, username: true, name: true } } } },
        attachments: { select: { id: true, name: true, size: true } },
        comments: {
          orderBy: { createdAt: "asc" },
          include: { user: { select: { id: true, username: true, name: true } } },
        },
      },
    });
    if (tl) {
      const date = tl.logDate ? istDateKey(tl.logDate) : tl.periodKey.split("#")[0];
      initialEffort = {
        id: tl.id,
        source: "TASK",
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
      };
    }
  }

  return (
    <AppShell me={session} active="tasks" sidebarItems={[]}>
      <div className="mb-3">
        <Breadcrumb
          items={[
            { label: "Dashboard", href: "/" },
            { label: "My Tasks", href: "/tasks" },
            { label: "Effort Detail" },
          ]}
        />
      </div>
      {initialEffort ? (
        <EffortDetailClient initialEffort={initialEffort} />
      ) : (
        <div className="rounded-lg border bg-card p-6">
          <h1 className="text-lg font-semibold">Effort Not Found</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            This effort entry could not be found or was deleted.
          </p>
        </div>
      )}
    </AppShell>
  );
}

import { currentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { AppShell } from "@app/components/AppShell";
import { Breadcrumb, apiPath } from "sanapp-common-ui";
import { TasksClient } from "@app/components/TasksClient";
import { MyTasksCalendarClient } from "@app/components/MyTasksCalendarClient";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { syncTaskLogs, periodKeyFor, scheduleDescription, isDueEligibleTask, type TaskSchedule } from "@/lib/tasks";
import { getSupervisedUserIds } from "@/lib/supervision";

export const dynamic = "force-dynamic";

export default async function TasksPage() {
  const me = await currentUser();
  if (!me) {
    return (
      <AppShell me={{ sub: "", username: "", name: "", email: "", role: "USER", primaryRole: "" }} sidebarItems={[]}>
        <p className="iipe-page-sub">Session not found.</p>
      </AppShell>
    );
  }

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
        orderBy: [{ periodKey: "desc" }, { loggedAt: "desc" }],
        take: 80,
        include: { user: { select: { id: true, username: true, name: true } } },
      },
    },
  });

  const withCurrent = tasks.map((t) => {
    const schedule: TaskSchedule = {
      recurrence: t.recurrence,
      weekday: t.weekday,
      dayOfMonth: t.dayOfMonth,
      monthOfYear: t.monthOfYear,
      anchorMonth: t.anchorMonth,
      specificDate: t.specificDate,
    };
    const cur = periodKeyFor(schedule);
    const mine = t.logs.find((l) => l.periodKey === cur && l.userId === me.id) ?? null;
    return {
      id: t.id,
      title: t.title,
      description: t.description,
      recurrence: t.recurrence,
      weekday: t.weekday,
      dayOfMonth: t.dayOfMonth,
      monthOfYear: t.monthOfYear,
      anchorMonth: t.anchorMonth,
      specificDate: t.specificDate?.toISOString() ?? null,
      scheduleText: scheduleDescription(schedule),
      reminderEnabled: t.reminderEnabled,
      reminderTime: t.reminderTime,
      excludeFromWorkHours: t.excludeFromWorkHours,
      isEvent: t.isEvent,
      createdByUserId: t.createdByUserId ?? null,
      createdByUser: t.createdByUser ?? null,
      isTransferredTask: Boolean(t.createdByUserId && t.createdByUserId !== t.userId),
      active: t.active,
      parentTaskId: t.parentTaskId ?? null,
      parentTask: t.parentTask ? { id: t.parentTask.id, title: t.parentTask.title } : null,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
      user: t.user,
      assignees: t.assignees.map((a) => a.user),
      viewers: t.viewers.map((v) => v.user),
      requesters: t.requesters.map((r) => r.user),
      participants: [
        t.user,
        ...t.assignees.map((a) => a.user),
      ].filter((u, i, arr) => u && arr.findIndex((x) => x!.id === u!.id) === i) as {
        id: string;
        username: string;
        name: string;
      }[],
      isCreator: t.userId === me.id,
      isDirectParticipant:
        t.userId === me.id || t.assignees.some((a) => a.userId === me.id),
      canLog:
        t.userId === me.id ||
        t.assignees.some((a) => a.userId === me.id) ||
        t.viewers.some((v) => v.userId === me.id) ||
        supervisedSet.has(t.userId),
      logOnBehalfOf:
        !(t.userId === me.id || t.assignees.some((a) => a.userId === me.id)) &&
        (t.viewers.some((v) => v.userId === me.id) || supervisedSet.has(t.userId)) &&
        t.user
          ? { id: t.user.id, username: t.user.username, name: t.user.name }
          : null,
      currentPeriod: cur,
      currentLog: mine
        ? {
            id: mine.id,
            userId: mine.userId,
            periodKey: mine.periodKey,
            status: mine.status,
            minutes: mine.minutes,
            note: mine.note,
            logDate: mine.logDate?.toISOString() ?? null,
            loggedAt: mine.loggedAt?.toISOString() ?? null,
            user: mine.user,
          }
        : null,
      logs: t.logs.map((l) => ({
        id: l.id,
        userId: l.userId,
        user: l.user,
        periodKey: l.periodKey,
        status: l.status,
        minutes: l.minutes,
        note: l.note,
        logDate: l.logDate?.toISOString() ?? null,
        loggedAt: l.loggedAt?.toISOString() ?? null,
      })),
    };
  });

  const dueCount = withCurrent.filter(
    (t) =>
      t.active &&
      t.isDirectParticipant &&
      isDueEligibleTask(t) &&
      t.currentLog &&
      (t.currentLog.status === "PENDING" || t.currentLog.status === "MISSED")
  ).length;
  const missedCount = withCurrent.filter(
    (t) =>
      t.active &&
      t.isDirectParticipant &&
      t.logs.some((l) => l.userId === me.id && l.status === "MISSED")
  ).length;

  const users = await prisma.appUser.findMany({
    orderBy: { name: "asc" },
    select: { id: true, username: true, name: true, role: true },
  });

  return (
    <AppShell
      me={{
        sub: me.ssoUserId ?? "",
        username: me.username,
        name: me.name,
        email: me.email ?? "",
        role: me.role,
        primaryRole: me.primaryRole ?? "",
      }}
      active="tasks"
      sidebarItems={[]}
    >
      <div className="mb-3">
        <Breadcrumb items={[{ label: "Dashboard", href: "/" }, { label: "My Tasks" }]} />
      </div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="iipe-page-title">My Tasks</h1>
          <p className="iipe-page-sub">
            Daily to yearly (and one-time) work — log time against any period, including past dates with comments.
            Closing a day requires a proof PDF (max 1 MB).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={apiPath("/hours/calendar?view=effort")} className="iipe-btn secondary">
            Effort Calendar
          </a>
          <a href={apiPath("/activity")} className="iipe-btn secondary">
            Recent activity
          </a>
          <a href={apiPath("/tasks/monitor")} className="iipe-btn">
            Task monitor
          </a>
          <a href={apiPath("/tasks/new")} className="iipe-btn">
            + New task
          </a>
        </div>
      </div>

      <Tabs defaultValue="calendar" className="space-y-4">
        <TabsList>
          <TabsTrigger value="calendar">Calendar View</TabsTrigger>
          <TabsTrigger value="list">Tasks List ({withCurrent.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="calendar">
          <MyTasksCalendarClient />
        </TabsContent>

        <TabsContent value="list" className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-lg border bg-card p-4">
              <p className="text-xs text-muted-foreground">Due now</p>
              <p className="mt-1 text-2xl font-bold text-primary">{dueCount}</p>
            </div>
            <div className="rounded-lg border bg-card p-4">
              <p className="text-xs text-muted-foreground">With missed periods</p>
              <p className="mt-1 text-2xl font-bold text-destructive">{missedCount}</p>
            </div>
            <div className="rounded-lg border bg-card p-4">
              <p className="text-xs text-muted-foreground">Total tasks</p>
              <p className="mt-1 text-2xl font-bold">{withCurrent.length}</p>
            </div>
          </div>

          <TasksClient initialTasks={withCurrent} meId={me.id} users={users} />
        </TabsContent>
      </Tabs>
    </AppShell>
  );
}

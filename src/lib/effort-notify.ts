import { prisma } from "@/lib/prisma";
import { getSupervisorUserIds } from "@/lib/supervision";
import { canViewTask } from "@/lib/tasks";

export type EffortSource = "TASK" | "REQUEST";

export function effortDirectUrl(source: EffortSource, id: string): string {
  const base = (process.env.APP_BASE_URL ?? "").replace(/\/$/, "");
  return `${base}/tasks/effort/${id}?source=${source}`;
}

/**
 * Resolve all distinct AppUser IDs connected to an effort entry:
 * effort viewers, requestedByUser, worker's work viewers (WorkSupervision),
 * plus task/request stakeholders.
 */
export async function resolveEffortAudience(
  source: EffortSource,
  effortId: string
): Promise<{ workerId: string | null; audienceIds: string[] }> {
  const ids = new Set<string>();

  if (source === "REQUEST") {
    const wl = await prisma.workLog.findUnique({
      where: { id: effortId },
      include: {
        viewers: { select: { userId: true } },
        request: {
          select: {
            requestedById: true,
            requestedForId: true,
            assignedPocId: true,
            workers: { select: { userId: true } },
          },
        },
      },
    });
    if (!wl) return { workerId: null, audienceIds: [] };

    if (wl.requestedByUserId) ids.add(wl.requestedByUserId);
    for (const v of wl.viewers) ids.add(v.userId);
    if (wl.request.requestedById) ids.add(wl.request.requestedById);
    if (wl.request.requestedForId) ids.add(wl.request.requestedForId);
    if (wl.request.assignedPocId) ids.add(wl.request.assignedPocId);
    for (const w of wl.request.workers) ids.add(w.userId);

    const workViewers = await getSupervisorUserIds([wl.pocId]);
    for (const id of workViewers) ids.add(id);

    return { workerId: wl.pocId, audienceIds: [...ids] };
  }

  const tl = await prisma.recurringTaskLog.findUnique({
    where: { id: effortId },
    include: {
      viewers: { select: { userId: true } },
      task: {
        select: {
          userId: true,
          assignees: { select: { userId: true } },
          viewers: { select: { userId: true } },
          requesters: { select: { userId: true } },
        },
      },
    },
  });
  if (!tl) return { workerId: null, audienceIds: [] };

  if (tl.requestedByUserId) ids.add(tl.requestedByUserId);
  for (const v of tl.viewers) ids.add(v.userId);
  ids.add(tl.task.userId);
  for (const a of tl.task.assignees) ids.add(a.userId);
  for (const v of tl.task.viewers) ids.add(v.userId);
  for (const r of tl.task.requesters) ids.add(r.userId);

  const workViewers = await getSupervisorUserIds([tl.userId]);
  for (const id of workViewers) ids.add(id);

  return { workerId: tl.userId, audienceIds: [...ids] };
}

/**
 * Determine whether `me` can view and comment on a specific effort entry.
 */
export async function canAccessEffort(
  source: EffortSource,
  effortId: string,
  me: { id: string; role: string; primaryRole?: string | null }
): Promise<boolean> {
  if (me.role === "ADMIN") return true;

  if (source === "REQUEST") {
    const wl = await prisma.workLog.findUnique({
      where: { id: effortId },
      select: { pocId: true },
    });
    if (!wl) return false;
    if (wl.pocId === me.id) return true;
    if (me.role === "POC") return true;
    const { audienceIds } = await resolveEffortAudience("REQUEST", effortId);
    return audienceIds.includes(me.id);
  }

  const tl = await prisma.recurringTaskLog.findUnique({
    where: { id: effortId },
    include: { task: true },
  });
  if (!tl) return false;
  if (tl.userId === me.id) return true;
  const { audienceIds } = await resolveEffortAudience("TASK", effortId);
  if (audienceIds.includes(me.id)) return true;
  return canViewTask(tl.task, me);
}

/**
 * Disabled: Log Request no longer sends app notifications or emails when
 * effort is logged or updated.
 */
export async function notifyEffortLogged(_params: {
  source: EffortSource;
  id: string;
  title: string;
  date: string;
  startMin: number | null;
  endMin: number | null;
  actualMinutes: number;
  note: string | null;
  worker: { id: string; name: string };
  recipientUserIds: string[];
}): Promise<void> {
  return;
}

/**
 * Disabled: Log Request no longer sends app notifications or emails when
 * a comment is posted on an effort entry.
 */
export async function notifyEffortComment(_params: {
  source: EffortSource;
  id: string;
  title: string;
  date: string;
  author: { id: string; name: string };
  commentBody: string;
  recipientUserIds: string[];
}): Promise<void> {
  return;
}

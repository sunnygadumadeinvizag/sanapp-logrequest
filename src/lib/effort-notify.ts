import { prisma } from "@/lib/prisma";
import { sendRelayEmail } from "@/lib/mail";
import { notify } from "@/lib/requests";
import { getSupervisorUserIds } from "@/lib/supervision";
import { canViewTask, formatMinutes } from "@/lib/tasks";

export type EffortSource = "TASK" | "REQUEST";

function fmtSlotMin(min: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(min)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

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
 * Notify all viewers/stakeholders (App Notification + Email with direct link)
 * when an effort entry is logged. Best-effort; never throws.
 */
export async function notifyEffortLogged(params: {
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
  try {
    const recipients = [...new Set(params.recipientUserIds.filter((id) => id && id !== params.worker.id))];
    if (recipients.length === 0) return;

    const directUrl = effortDirectUrl(params.source, params.id);
    const slotText =
      params.startMin !== null && params.endMin !== null
        ? `${fmtSlotMin(params.startMin)}–${fmtSlotMin(params.endMin)} (${formatMinutes(Math.max(0, params.endMin - params.startMin))})`
        : "Unscheduled";
    const effortText = formatMinutes(params.actualMinutes);
    const kindLabel = params.source === "REQUEST" ? "Request" : "Task";
    const notifTitle = `[Viewer] Effort logged: ${params.title}`;
    const notifBody = `${params.worker.name} logged ${effortText} on ${params.date} (${slotText})${params.note ? ` — ${params.note}` : ""}`;

    await notify(recipients, "EFFORT_LOGGED", notifTitle, notifBody, undefined, directUrl);

    const users = await prisma.appUser.findMany({
      where: { id: { in: recipients } },
      select: { email: true },
    });
    const emails = users.map((u) => u.email ?? "").filter(Boolean);
    if (emails.length > 0) {
      const emailLines = [
        `Hello,`,
        ``,
        `${params.worker.name} logged effort on a ${kindLabel} you are viewing or linked to:`,
        ``,
        `${kindLabel}: ${params.title}`,
        `Date: ${params.date}`,
        `Duration (Time Slot): ${slotText}`,
        `Actual Effort: ${effortText}`,
        params.note ? `Work Note: ${params.note}` : null,
        ``,
        `View details and respond with a comment:`,
        directUrl,
        ``,
        `— IIPE Log Request`,
      ].filter((line): line is string => line !== null);

      await sendRelayEmail(
        emails,
        `[IIPE Log Request] Effort logged: ${params.title} (${params.date})`,
        emailLines.join("\n")
      );
    }
  } catch (err) {
    console.error("notifyEffortLogged failed:", err);
  }
}

/**
 * Notify participants (App Notification + Email with direct link) when a viewer
 * or worker posts a comment on an effort entry. Best-effort; never throws.
 */
export async function notifyEffortComment(params: {
  source: EffortSource;
  id: string;
  title: string;
  date: string;
  author: { id: string; name: string };
  commentBody: string;
  recipientUserIds: string[];
}): Promise<void> {
  try {
    const recipients = [...new Set(params.recipientUserIds.filter((id) => id && id !== params.author.id))];
    if (recipients.length === 0) return;

    const directUrl = effortDirectUrl(params.source, params.id);
    const kindLabel = params.source === "REQUEST" ? "Request" : "Task";
    const notifTitle = `[Viewer] New comment on effort: ${params.title}`;
    const notifBody = `${params.author.name} (${params.date}): ${params.commentBody.slice(0, 200)}`;

    await notify(recipients, "EFFORT_COMMENT", notifTitle, notifBody, undefined, directUrl);

    const users = await prisma.appUser.findMany({
      where: { id: { in: recipients } },
      select: { email: true },
    });
    const emails = users.map((u) => u.email ?? "").filter(Boolean);
    if (emails.length > 0) {
      const emailLines = [
        `Hello,`,
        ``,
        `${params.author.name} posted a comment on the following ${kindLabel} effort (${params.date}):`,
        ``,
        `${kindLabel}: ${params.title}`,
        `Comment:`,
        params.commentBody,
        ``,
        `Click the link below to sign in and reply:`,
        directUrl,
        ``,
        `— IIPE Log Request`,
      ];

      await sendRelayEmail(
        emails,
        `[IIPE Log Request] Comment on effort: ${params.title} (${params.date})`,
        emailLines.join("\n")
      );
    }
  } catch (err) {
    console.error("notifyEffortComment failed:", err);
  }
}

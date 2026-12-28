import { prisma } from "@/lib/prisma";

export type SupervisionActor = {
  id: string;
  primaryRole: string | null;
};

/**
 * Return distinct active supervisor AppUser IDs for any of the given subject users
 * (resolving both direct `supervisorUserId` rules and designation `supervisorRole`
 * rules where `AppUser.primaryRole === supervisorRole`). Never includes a subject
 * supervising themselves.
 */
export async function getSupervisorUserIds(subjectUserIds: string[]): Promise<string[]> {
  const uniqueSubjects = [...new Set(subjectUserIds.filter(Boolean))];
  if (uniqueSubjects.length === 0) return [];

  const rules = await prisma.workSupervision.findMany({
    where: {
      active: true,
      subjectUserId: { in: uniqueSubjects },
    },
    select: {
      subjectUserId: true,
      supervisorUserId: true,
      supervisorRole: true,
    },
  });
  if (rules.length === 0) return [];

  const directIds = new Set<string>();
  const roles = new Set<string>();
  for (const r of rules) {
    if (r.supervisorUserId) directIds.add(r.supervisorUserId);
    if (r.supervisorRole) roles.add(r.supervisorRole);
  }

  if (roles.size > 0) {
    const roleUsers = await prisma.appUser.findMany({
      where: { primaryRole: { in: [...roles] } },
      select: { id: true },
    });
    for (const u of roleUsers) directIds.add(u.id);
  }

  for (const s of uniqueSubjects) directIds.delete(s);
  return [...directIds];
}

/**
 * Return distinct subject AppUser IDs supervised by the given user (via direct
 * assignment OR matching `primaryRole`), excluding self.
 */
export async function getSupervisedUserIds(supervisor: SupervisionActor): Promise<string[]> {
  const orFilters: Record<string, unknown>[] = [{ supervisorUserId: supervisor.id }];
  if (supervisor.primaryRole) {
    orFilters.push({ supervisorRole: supervisor.primaryRole });
  }

  const rules = await prisma.workSupervision.findMany({
    where: {
      active: true,
      OR: orFilters,
    },
    select: { subjectUserId: true },
  });

  const ids = new Set<string>();
  for (const r of rules) {
    if (r.subjectUserId !== supervisor.id) ids.add(r.subjectUserId);
  }
  return [...ids];
}

/** Check if the user supervises anyone involved on a request. */
export async function canSuperviseRequest(
  supervisor: SupervisionActor,
  req: {
    requestedById: string;
    requestedForId: string;
    assignedPocId: string | null;
    workers?: { userId: string }[];
  }
): Promise<boolean> {
  const supervised = new Set(await getSupervisedUserIds(supervisor));
  if (supervised.size === 0) return false;
  if (supervised.has(req.requestedById)) return true;
  if (supervised.has(req.requestedForId)) return true;
  if (req.assignedPocId && supervised.has(req.assignedPocId)) return true;
  if (req.workers?.some((w) => supervised.has(w.userId))) return true;
  return false;
}

/**
 * Disabled: Log Request no longer sends app notifications to supervisors/viewers.
 */
export async function notifySupervisors(
  _subjectUserIds: string[],
  _excludeUserIds: string[],
  _title: string,
  _body: string,
  _requestId?: string
) {
  return;
}

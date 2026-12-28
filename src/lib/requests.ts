import { cookies } from "next/headers";
import { verifyAppSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { fmtRequestNumber, fmtIstDateTime } from "@/lib/labels";

/** Current local user, or null when not signed in. */
export async function sessionUser() {
  const store = await cookies();
  const token = store.get("app5_session")?.value;
  const user = token ? await verifyAppSession(token) : null;
  if (!user) return null;
  return prisma.appUser.findUnique({ where: { username: user.username } });
}

/**
 * Disabled: Log Request no longer sends any app notifications.
 * Kept as a no-op so existing callers stay compatible.
 */
export async function notify(
  _userIds: string[],
  _kind: string,
  _title: string,
  _body: string,
  _requestId?: string,
  _customHref?: string
) {
  return;
}

/** Serialize a request row for the JSON API (include common relations). */
export function serializeRequest(r: any) {
  return {
    id: r.id,
    number: r.number,
    requestId: fmtRequestNumber(r.number),
    title: r.title,
    description: r.description,
    location: r.location ?? null,
    contactTime: r.contactTime ?? null,
    contactPhone: r.contactPhone ?? null,
    status: r.status,
    priority: r.priority,
    totalWorkMinutes: r.totalWorkMinutes,
    closedAt: r.closedAt ? r.closedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    assetTag: r.assetTag ?? null,
    assetName: r.assetName ?? null,
    appName: r.appName ?? null,
    resolution: r.resolution ?? null,
    resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
    category: r.category ? { id: r.category.id, name: r.category.name } : null,
    subCategory: r.subCategory ? { id: r.subCategory.id, name: r.subCategory.name } : null,
    requestedBy: r.requestedBy ? { id: r.requestedBy.id, username: r.requestedBy.username, name: r.requestedBy.name } : null,
    requestedFor: r.requestedFor ? { id: r.requestedFor.id, username: r.requestedFor.username, name: r.requestedFor.name } : null,
    assignedPoc: r.assignedPoc ? { id: r.assignedPoc.id, username: r.assignedPoc.username, name: r.assignedPoc.name } : null,
  };
}

export type QueueSlot = { position: number; total: number };

/**
 * Where each still-unassigned request sits in its queue — "3 of 7" — counted
 * over the requests waiting in the same place (same category + sub-category,
 * oldest first), which is the order a POC takes them in. Requests a POC has
 * already taken get no entry.
 *
 * Takes the rows a page already loaded and runs one query per distinct queue,
 * so a 10-row list costs a couple of queries, not one per row.
 */
export async function queueSlotsFor(
  rows: {
    id: string;
    categoryId?: string | null;
    subCategoryId?: string | null;
    assignedPocId?: string | null;
    status?: string;
  }[]
): Promise<Map<string, QueueSlot>> {
  const slots = new Map<string, QueueSlot>();
  const queues = new Map<string, { categoryId: string; subCategoryId: string | null }>();

  for (const row of rows) {
    if (row.assignedPocId || row.status !== "OPEN" || !row.categoryId) continue;
    const key = `${row.categoryId}::${row.subCategoryId ?? ""}`;
    if (!queues.has(key)) {
      queues.set(key, { categoryId: row.categoryId, subCategoryId: row.subCategoryId ?? null });
    }
  }

  await Promise.all(
    [...queues.values()].map(async (queue) => {
      const waiting = await prisma.request.findMany({
        where: {
          status: "OPEN",
          assignedPocId: null,
          categoryId: queue.categoryId,
          subCategoryId: queue.subCategoryId,
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true },
      });
      waiting.forEach((w, i) => slots.set(w.id, { position: i + 1, total: waiting.length }));
    })
  );

  return slots;
}

export { fmtRequestNumber, fmtIstDateTime };

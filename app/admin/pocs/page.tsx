import { currentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { AppShell } from "@app/components/AppShell";
import { AdminPocsClient, type PocDirectoryEntry } from "@app/components/AdminPocsClient";
import { Breadcrumb } from "sanapp-common-ui";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function AdminPocsDirectoryPage() {
  const me = await currentUser();
  if (!me || me.role !== "ADMIN") notFound();

  const [assignments, categories, openGrouped] = await Promise.all([
    prisma.pocAssignment.findMany({
      where: { active: true },
      include: {
        user: { select: { id: true, name: true, username: true, email: true, primaryRole: true } },
        category: { select: { id: true, name: true } },
        subCategory: { select: { id: true, name: true } },
      },
      orderBy: [{ user: { name: "asc" } }, { category: { name: "asc" } }, { queueOrder: "asc" }],
    }),
    prisma.category.findMany({
      where: { active: true },
      select: { id: true, name: true },
      orderBy: [{ order: "asc" }, { name: "asc" }],
    }),
    prisma.request.groupBy({
      by: ["assignedPocId"],
      where: {
        assignedPocId: { not: null },
        status: { in: ["OPEN", "ASSIGNED", "IN_PROGRESS", "PENDING"] },
      },
      _count: { _all: true },
    }),
  ]);

  const openMap = new Map<string, number>();
  for (const row of openGrouped) {
    if (row.assignedPocId) openMap.set(row.assignedPocId, row._count._all);
  }

  const byUser = new Map<string, PocDirectoryEntry>();
  for (const a of assignments) {
    let entry = byUser.get(a.userId);
    if (!entry) {
      entry = {
        userId: a.userId,
        name: a.user.name,
        username: a.user.username,
        email: a.user.email,
        primaryRole: a.user.primaryRole,
        openCount: openMap.get(a.userId) ?? 0,
        assignments: [],
      };
      byUser.set(a.userId, entry);
    }
    entry.assignments.push({
      id: a.id,
      categoryId: a.categoryId,
      categoryName: a.category.name,
      subCategoryName: a.subCategory?.name ?? null,
      queueOrder: a.queueOrder,
    });
  }

  const session = {
    sub: me.ssoUserId ?? "",
    username: me.username,
    name: me.name,
    email: me.email ?? "",
    role: me.role,
    primaryRole: me.primaryRole ?? "",
  };

  return (
    <AppShell me={session} active="admin" sidebarItems={[]}>
      <div className="mb-3">
        <Breadcrumb
          items={[
            { label: "App Admin Console", href: "/admin" },
            { label: "Categories & POCs", href: "/admin/categories" },
            { label: "POC Directory" },
          ]}
        />
      </div>
      <h1 className="iipe-page-title">POC Directory</h1>
      <p className="iipe-page-sub">
        Complete read-only overview of every active point-of-contact (POC) and the categories and
        sub-categories they handle. Manage assignments under Categories &amp; POCs.
      </p>
      <div className="mt-4">
        <AdminPocsClient pocs={[...byUser.values()]} categories={categories} />
      </div>
    </AppShell>
  );
}

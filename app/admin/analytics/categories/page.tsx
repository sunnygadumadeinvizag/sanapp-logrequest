import { currentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { AppShell } from "@app/components/AppShell";
import { Breadcrumb } from "sanapp-common-ui";
import { notFound } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AdminCategoryAnalyticsClient } from "@app/components/AdminCategoryAnalyticsClient";

export const dynamic = "force-dynamic";

export default async function AdminCategoryAnalyticsPage() {
  const me = await currentUser();
  if (!me || me.role !== "ADMIN") notFound();

  const [categories, requests] = await Promise.all([
    prisma.category.findMany({
      orderBy: { order: "asc" },
      include: { subCategories: { where: { active: true }, orderBy: { order: "asc" } } },
    }),
    prisma.request.findMany({ select: { status: true, categoryId: true, subCategoryId: true } }),
  ]);

  const catRows = categories.map((c) => {
    const catReqs = requests.filter((r) => r.categoryId === c.id);
    const subs = c.subCategories.map((s) => {
      const subReqs = catReqs.filter((r) => r.subCategoryId === s.id);
      return {
        name: s.name,
        raised: subReqs.length,
        solved: subReqs.filter((r) => r.status === "CLOSED").length,
        resolved: subReqs.filter((r) => r.status === "RESOLVED").length,
        inFlight: subReqs.filter((r) => ["OPEN", "ASSIGNED", "IN_PROGRESS", "PENDING"].includes(r.status)).length,
      };
    });
    return {
      name: c.name,
      raised: catReqs.length,
      solved: catReqs.filter((r) => r.status === "CLOSED").length,
      resolved: catReqs.filter((r) => r.status === "RESOLVED").length,
      inFlight: catReqs.filter((r) => ["OPEN", "ASSIGNED", "IN_PROGRESS", "PENDING"].includes(r.status)).length,
      subs,
    };
  });

  const totals = catRows.reduce(
    (acc, c) => ({
      raised: acc.raised + c.raised,
      solved: acc.solved + c.solved,
      resolved: acc.resolved + c.resolved,
      inFlight: acc.inFlight + c.inFlight,
    }),
    { raised: 0, solved: 0, resolved: 0, inFlight: 0 }
  );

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
            { label: "Full Tracking", href: "/admin/tracking" },
            { label: "Categories" },
          ]}
        />
      </div>
      <h1 className="iipe-page-title">Category tracking</h1>
      <p className="iipe-page-sub">
        Requests raised, solved and in flight for every category and sub-category.
      </p>

      <div className="mt-4 grid gap-4 sm:grid-cols-4">
        <Card><CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">Total raised</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{totals.raised}</CardContent></Card>
        <Card><CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">Solved (closed)</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{totals.solved}</CardContent></Card>
        <Card><CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">Resolved (pending close)</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{totals.resolved}</CardContent></Card>
        <Card><CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">In flight</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{totals.inFlight}</CardContent></Card>
      </div>

      <AdminCategoryAnalyticsClient catRows={catRows} />
    </AppShell>
  );
}

import { currentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { AppShell } from "@app/components/AppShell";
import { RecentActivityClient } from "@app/components/RecentActivityClient";
import { Breadcrumb } from "sanapp-common-ui";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function ActivityPage() {
  const me = await currentUser();
  if (!me) notFound();

  const canViewOthers = me.role === "ADMIN" || me.role === "POC";
  const users = canViewOthers
    ? await prisma.appUser.findMany({
        orderBy: { name: "asc" },
        select: { id: true, name: true, username: true, role: true },
      })
    : [];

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
      active="activity"
      sidebarItems={[]}
    >
      <div className="mb-3">
        <Breadcrumb
          items={[{ label: "Dashboard", href: "/" }, { label: "Recent Activity" }]}
        />
      </div>
      <h1 className="iipe-page-title">Recent Activity</h1>
      <p className="iipe-page-sub">
        Track everything you created, updated, logged, or commented on — most recent first. Click any entry to jump straight to that task, effort log, or request.
      </p>
      <div className="mt-4">
        <RecentActivityClient
          meId={me.id}
          canViewOthers={canViewOthers}
          users={users}
        />
      </div>
    </AppShell>
  );
}

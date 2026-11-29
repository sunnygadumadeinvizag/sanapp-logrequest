import type { LucideIcon } from "lucide-react";
import { Activity, ArrowRight, BarChart3, CheckSquare, Clock, PieChart, Tags, Ticket, Users } from "lucide-react";
import { currentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { AppShell } from "@app/components/AppShell";
import { apiPath } from "sanapp-common-ui";
import { STATUS_LABELS, fmtMinutes } from "@/lib/labels";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const me = await currentUser();
  if (!me || me.role !== "ADMIN") notFound();

  const [open, assigned, inProgress, pending, resolved, closed, cancelled, users, pocs, minutes] =
    await Promise.all([
      prisma.request.count({ where: { status: "OPEN" } }),
      prisma.request.count({ where: { status: "ASSIGNED" } }),
      prisma.request.count({ where: { status: "IN_PROGRESS" } }),
      prisma.request.count({ where: { status: "PENDING" } }),
      prisma.request.count({ where: { status: "RESOLVED" } }),
      prisma.request.count({ where: { status: "CLOSED" } }),
      prisma.request.count({ where: { status: "CANCELLED" } }),
      prisma.appUser.count(),
      prisma.appUser.count({ where: { role: { in: ["POC", "ADMIN"] } } }),
      prisma.request.aggregate({ _sum: { totalWorkMinutes: true } }),
    ]);

  const session = {
    sub: me.ssoUserId ?? "",
    username: me.username,
    name: me.name,
    email: me.email ?? "",
    role: me.role,
    primaryRole: me.primaryRole ?? "",
  };

  const managementLinks = [
    { href: "/admin/categories", title: "Categories & POCs", desc: "who may raise requests, POC queue order", icon: Tags },
    { href: "/admin/pocs", title: "POC Directory", desc: "complete read-only overview of all POCs and categories", icon: Users },
    { href: "/admin/tracking", title: "Full Tracking", desc: "filter every request, user and POC workload", icon: BarChart3 },
    { href: "/admin/analytics/users", title: "Tracking: Users", desc: "who raised what, solved counts, work time", icon: Users },
    { href: "/admin/analytics/categories", title: "Tracking: Categories", desc: "raised vs solved per category and sub-category", icon: PieChart },
    { href: "/admin/tasks", title: "Task Oversight", desc: "recurring tasks, due/missed/completed across all users", icon: CheckSquare },
  ];

  return (
    <AppShell me={session} active="admin" sidebarItems={[]}>
      <h1 className="iipe-page-title">App Admin Console</h1>
      <p className="iipe-page-sub">Complete tracking of everything — categories, POCs, users and requests.</p>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Users" value={users} sub={`${pocs} POCs / admins`} icon={Users} />
        <Stat label="Total requests" value={open + assigned + inProgress + pending + resolved + closed + cancelled} icon={Ticket} />
        <Stat label="Total work logged" value={fmtMinutes(minutes._sum.totalWorkMinutes ?? 0)} icon={Clock} />
        <Stat label="Open & in-flight" value={open + assigned + inProgress + pending} icon={Activity} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-sm">Requests by status</CardTitle></CardHeader>
          <CardContent className="space-y-2.5">
            {[
              ["OPEN", open],
              ["ASSIGNED", assigned],
              ["IN_PROGRESS", inProgress],
              ["PENDING", pending],
              ["RESOLVED", resolved],
              ["CLOSED", closed],
              ["CANCELLED", cancelled],
            ].map(([k, v]) => (
              <div key={k as string} className="flex items-center justify-between rounded-md px-2 py-1 text-sm hover:bg-muted/40">
                <span className="text-muted-foreground">{STATUS_LABELS[k as string] ?? k}</span>
                <a href={apiPath(`/admin/tracking?status=${k}`)} className="font-semibold text-primary tabular-nums hover:underline">{v}</a>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-sm">Management</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {managementLinks.map((item) => {
              const Icon = item.icon;
              return (
                <a
                  key={item.href}
                  href={apiPath(item.href)}
                  className="group flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-3 no-underline transition-all hover:border-primary/40 hover:bg-muted/30 hover:no-underline"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 text-sm">
                      <span className="font-medium text-foreground">{item.title}</span>
                      <span className="text-muted-foreground"> — {item.desc}</span>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                </a>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}

function Stat({ label, value, sub, icon: Icon }: { label: string; value: number | string; sub?: string; icon: LucideIcon }) {
  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-muted-foreground">{label}</p>
            <p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">{value}</p>
            {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
          </div>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Icon className="h-4 w-4" />
          </span>
        </div>
      </CardContent>
    </Card>
  );
}

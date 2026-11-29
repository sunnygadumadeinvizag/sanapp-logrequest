import { currentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { AppShell } from "@app/components/AppShell";
import { Breadcrumb, apiPath } from "sanapp-common-ui";
import { notFound } from "next/navigation";
import { fmtMinutes } from "@/lib/labels";
import { DatePickerField } from "@app/components/DatePickerField";
import { AdminUserAnalyticsTable } from "@app/components/AdminUserAnalyticsTable";

export const dynamic = "force-dynamic";

const IST_MS = (5 * 60 + 30) * 60 * 1000;
const istDayStart = (d: string) => new Date(new Date(`${d}T00:00:00Z`).getTime() - IST_MS);
const istDayEnd = (d: string) => new Date(new Date(`${d}T23:59:59.999Z`).getTime() - IST_MS);

export default async function AdminUserAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const me = await currentUser();
  if (!me || me.role !== "ADMIN") notFound();

  const sp = await searchParams;
  const from = sp.from ?? "";
  const to = sp.to ?? "";

  const createdWhere: Record<string, unknown> = {};
  if (from) createdWhere.createdAt = { gte: istDayStart(from) };
  if (to) {
    const toEnd = istDayEnd(to);
    createdWhere.createdAt = { ...(createdWhere.createdAt as object), lte: toEnd };
  }

  const [users, requests] = await Promise.all([
    prisma.appUser.findMany({
      orderBy: { name: "asc" },
      select: { id: true, username: true, name: true, primaryRole: true, role: true },
    }),
    prisma.request.findMany({
      where: createdWhere,
      select: {
        status: true,
        requestedById: true,
        requestedForId: true,
        assignedPocId: true,
        totalWorkMinutes: true,
      },
    }),
  ]);

  const rows = users
    .map((u) => {
      const raised = requests.filter((r) => r.requestedById === u.id).length;
      const raisedFor = requests.filter((r) => r.requestedById === u.id && r.requestedForId !== u.id).length;
      const assigned = requests.filter((r) => r.assignedPocId === u.id).length;
      const solved = requests.filter((r) => r.assignedPocId === u.id && r.status === "CLOSED").length;
      const workMinutes = requests
        .filter((r) => r.assignedPocId === u.id)
        .reduce((acc, r) => acc + r.totalWorkMinutes, 0);
      return { u, raised, raisedFor, assigned, solved, workMinutes };
    })
    .sort((a, b) => b.raised - a.raised || b.assigned - a.assigned);

  const session = {
    sub: me.ssoUserId ?? "",
    username: me.username,
    name: me.name,
    email: me.email ?? "",
    role: me.role,
    primaryRole: me.primaryRole ?? "",
  };

  const exportQs = new URLSearchParams();
  if (from) exportQs.set("from", from);
  if (to) exportQs.set("to", to);

  return (
    <AppShell me={session} active="admin" sidebarItems={[]}>
      <div className="mb-3">
        <Breadcrumb
          items={[
            { label: "App Admin Console", href: "/admin" },
            { label: "Full Tracking", href: "/admin/tracking" },
            { label: "Users" },
          ]}
        />
      </div>
      <h1 className="iipe-page-title">User tracking</h1>
      <p className="iipe-page-sub">
        Which user raised which requests, how many they raised, how many were solved and the work hours involved.
        Click a person for their complete request-by-request history.
      </p>

      <form method="get" action={apiPath("/admin/analytics/users")} className="mt-4 flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
        <div className="iipe-field">
          <label htmlFor="from">Raised from</label>
          <DatePickerField id="from" name="from" defaultValue={from} />
        </div>
        <div className="iipe-field">
          <label htmlFor="to">Raised to</label>
          <DatePickerField id="to" name="to" defaultValue={to} />
        </div>
        <div className="flex items-end gap-2">
          <button type="submit" className="iipe-btn">Apply</button>
          <a href={apiPath("/admin/analytics/users")} className="iipe-btn ghost">Reset</a>
          <a
            href={apiPath(`/api/admin/analytics/export${exportQs.toString() ? `?${exportQs}` : ""}`)}
            className="iipe-btn secondary"
            title="Download this report as Excel"
          >
            Export Excel ↓
          </a>
        </div>
      </form>

      <div className="mt-4">
        <AdminUserAnalyticsTable
          rows={rows.map(({ u, raised, raisedFor, assigned, solved, workMinutes }) => ({
            id: u.id,
            username: u.username,
            name: u.name,
            primaryRole: u.primaryRole,
            raised,
            raisedFor,
            assigned,
            solved,
            workMinutes,
          }))}
          exportQuery={exportQs.toString()}
        />
      </div>
    </AppShell>
  );
}

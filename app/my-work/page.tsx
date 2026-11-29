import { currentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { AppShell } from "@app/components/AppShell";
import { MyWorkTablesClient } from "@app/components/MyWorkTablesClient";
import { fmtMinutes } from "@/lib/labels";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function MyWorkPage() {
  const me = await currentUser();
  if (!me || (me.role !== "POC" && me.role !== "ADMIN")) notFound();

  const [workLogs, closed, handled, totalMinutes] = await Promise.all([
    prisma.workLog.findMany({
      where: { pocId: me.id, endedAt: { not: null } },
      orderBy: { endedAt: "desc" },
      include: { request: { select: { id: true, number: true, title: true } } },
    }),
    prisma.request.count({
      where: {
        OR: [{ assignedPocId: me.id }],
        status: "CLOSED",
      },
    }),
    prisma.request.count({
      where: {
        assignedPocId: me.id,
        status: { notIn: ["OPEN", "CANCELLED"] },
      },
    }),
    prisma.request.aggregate({
      where: { assignedPocId: me.id },
      _sum: { totalWorkMinutes: true },
    }),
  ]);

  const perRequest = new Map<string, { reqId: string; number: number; title: string; minutes: number; sessions: number }>();
  for (const w of workLogs) {
    const key = w.requestId;
    const cur = perRequest.get(key) ?? {
      reqId: w.requestId,
      number: w.request.number,
      title: w.request.title,
      minutes: 0,
      sessions: 0,
    };
    cur.minutes += w.minutes;
    cur.sessions += 1;
    perRequest.set(key, cur);
  }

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
      active="my-work"
      sidebarItems={[]}
    >
      <h1 className="iipe-page-title">My Work</h1>
      <p className="iipe-page-sub">Track how much work you have done and how much time you have spent.</p>

      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader><CardTitle className="text-sm">Requests handled</CardTitle></CardHeader>
          <CardContent><p className="text-2xl font-bold">{handled}</p></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-sm">Closed</CardTitle></CardHeader>
          <CardContent><p className="text-2xl font-bold">{closed}</p></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-sm">Total time spent</CardTitle></CardHeader>
          <CardContent><p className="text-2xl font-bold">{fmtMinutes(totalMinutes._sum.totalWorkMinutes ?? 0)}</p></CardContent>
        </Card>
      </div>

      <MyWorkTablesClient
        perRequest={[...perRequest.values()]}
        sessions={workLogs.map((w) => ({
          id: w.id,
          requestId: w.requestId,
          number: w.request.number,
          title: w.request.title,
          note: w.note,
          startedAtIso: w.startedAt ? w.startedAt.toISOString() : "",
          minutes: w.minutes,
        }))}
      />
    </AppShell>
  );
}

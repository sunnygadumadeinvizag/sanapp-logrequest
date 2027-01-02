import { currentUser } from "@/lib/auth";
import { listViewablePeopleForHours } from "@/lib/hours";
import { AppShell } from "@app/components/AppShell";
import { Breadcrumb, apiPath } from "sanapp-common-ui";
import { HoursCalendarClient } from "@app/components/HoursCalendarClient";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function HoursCalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ user?: string; month?: string; view?: string }>;
}) {
  const me = await currentUser();
  if (!me) notFound();
  const sp = await searchParams;
  const people = await listViewablePeopleForHours(me);
  const canViewOthers = people.length > 1 || me.role === "POC" || me.role === "ADMIN";

  const target = sp.user && people.some((p) => p.id === sp.user) ? sp.user : me.id;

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
      active="hours"
      sidebarItems={[]}
    >
      <div className="mb-3">
        <Breadcrumb
          items={[
            { label: "Dashboard", href: "/" },
            { label: "Effort Summary", href: "/hours" },
            { label: "Effort Calendar" },
          ]}
        />
      </div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="iipe-page-title">Effort Calendar</h1>
          <p className="iipe-page-sub">
            Month view and stacked effort bars — filter by task, day type, location, and timing. Tap a day for actual effort, duration, and breakdown.
          </p>
        </div>
        <a href={apiPath("/hours")} className="iipe-btn">
          Summary
        </a>
      </div>

      <HoursCalendarClient
        meId={me.id}
        canViewOthers={canViewOthers}
        people={people}
        initialMonth={sp.month}
        viewUserId={target}
        initialView={sp.view === "effort" ? "effort" : "month"}
      />
    </AppShell>
  );
}

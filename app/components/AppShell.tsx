import type { ReactNode } from "react";
import { cookies } from "next/headers";
import {
  AppsMenu,
  getPlatformNav,
  lookupAppName,
  PageShell,
  queryAppNotifications,
  SessionGuard,
  UserMenu,
} from "sanapp-common-ui";
import type { AppUserSession } from "@/lib/session";
import { verifyAppSession } from "@/lib/session";
import { roleLabel } from "@/lib/labels";
import { prisma } from "@/lib/prisma";
import { NotifBell } from "./NotifBell";

const SSO_BASE_URL = process.env.SSO_BASE_URL ?? "http://localhost:3000";
const MAIN_BASE_URL = process.env.MAIN_BASE_URL ?? "http://localhost:3001";

export type SidebarItem = { label: string; href: string; active?: boolean; heading?: boolean };

export async function AppShell({
  me,
  active = "home",
  sidebarItems,
  children,
}: {
  me: AppUserSession;
  active?: "home" | "requests" | "queue" | "my-work" | "notifications" | "tasks" | "admin" | "hours" | "supervision" | "activity";
  sidebarItems: SidebarItem[];
  children: ReactNode;
}) {
  // The registry name for this deployment (one project can host several apps):
  // resolved from sanapp-main by base path, falling back to the project name.
  const appName = await lookupAppName({
    mainBaseUrl: MAIN_BASE_URL,
    appKey: process.env.MAIN_API_KEY,
    basePath: process.env.BASE_PATH ?? "/logrequest",
    fallback: "Log Request",
  });
  // The central SSO role is carried in the session JWT (pages rebuild the
  // AppUserSession literal from the local row, so re-derive it here).
  const ssoRole =
    (await verifyAppSession((await cookies()).get("app5_session")?.value ?? ""))?.ssoRole ??
    "USER";
  const isSuperAdmin = ssoRole === "SUPER_ADMIN";
  const local = await prisma.appUser.findUnique({ where: { username: me.username } });
  // Unread count from the central hub in Main (scoped to this app's pushes).
  const unread = local
    ? await queryAppNotifications({
        mainBaseUrl: MAIN_BASE_URL,
        appKey: process.env.MAIN_API_KEY,
        username: me.username,
        scope: "app",
        unreadOnly: true,
        limit: 1,
      })
    : null;
  const unreadCount = unread?.unread ?? 0;

  const isPoc = local?.role === "POC" || local?.role === "ADMIN";

  // Recurring-task due badge (current period still PENDING/MISSED for me).
  let dueCount = 0;
  if (local) {
    try {
      const userId = local.id;
      const { sendDueReminders, periodKeyFor, isDueEligibleTask } = await import("@/lib/tasks");
      // Sync the period logs and push any due/missed reminder (deduped per period).
      await sendDueReminders(userId);
      const dueTasks = await prisma.recurringTask.findMany({
        where: {
          active: true,
          OR: [{ userId }, { assignees: { some: { userId } } }],
        },
        include: { logs: { where: { userId }, orderBy: { periodKey: "desc" }, take: 3 } },
      });
      dueCount = dueTasks
        .filter((t) => isDueEligibleTask(t))
        .filter((t) => {
          const cur = periodKeyFor({
            recurrence: t.recurrence,
            weekday: t.weekday,
            dayOfMonth: t.dayOfMonth,
            monthOfYear: t.monthOfYear,
            anchorMonth: t.anchorMonth,
            specificDate: t.specificDate,
          });
          return t.logs.some(
            (l) => l.periodKey === cur && (l.status === "PENDING" || l.status === "MISSED")
          );
        }).length;
    } catch {
      dueCount = 0;
    }
  }

  const baseItems: SidebarItem[] = [
    { label: "Dashboard", href: "/", active: active === "home" },
    { label: "My Requests", href: "/requests", active: active === "requests" },
    { label: "New Request", href: "/requests/new" },
  ];
  if (isPoc) {
    baseItems.push(
      { label: "POC Queue", href: "/queue", active: active === "queue" },
      { label: "My Work", href: "/my-work", active: active === "my-work" }
    );
  }
  baseItems.push({
    label: dueCount > 0 ? `My Tasks (${dueCount} due)` : "My Tasks",
    href: "/tasks",
    active: active === "tasks",
  });
  baseItems.push({
    label: "Effort Summary",
    href: "/hours",
    active: active === "hours",
  });
  baseItems.push({
    label: "Recent Activity",
    href: "/activity",
    active: active === "activity",
  });
  baseItems.push({
    label: "Work Viewers",
    href: "/supervision",
    active: active === "supervision",
  });
  baseItems.push({
    label: unreadCount > 0 ? `App Notifications (${unreadCount})` : "App Notifications",
    href: "/notifications",
    active: active === "notifications",
  });
  if (isPoc) {
    baseItems.push({
      label: "Team Hours",
      href: "/admin/hours",
    });
  }
  if (local?.role === "ADMIN") {
    baseItems.push(
      { label: "App Admin Console", href: "/admin", heading: true, active: active === "admin" },
      { label: "Categories & POCs", href: "/admin/categories" },
      { label: "POC Directory", href: "/admin/pocs" },
      { label: "Full Tracking", href: "/admin/tracking" },
      { label: "Tracking: Users", href: "/admin/analytics/users" },
      { label: "Tracking: Categories", href: "/admin/analytics/categories" },
      { label: "Task Oversight", href: "/admin/tasks" }
    );
  } else if (local?.role === "POC") {
    baseItems.push({
      label: "Task Oversight",
      href: "/admin/tasks",
      active: active === "admin",
    });
  }
  const items = [...baseItems, ...sidebarItems];

  const themeRes = await fetch(`${SSO_BASE_URL}/api/theme`, {
    cache: "no-store",
    signal: AbortSignal.timeout(2000),
  }).then((r) => r.json()).catch(() => ({}));
  const showAccount = !themeRes.accountDisplayDisabled || isSuperAdmin;

  return (
    <PageShell
      appName={appName}
      header={{
        navItems: getPlatformNav({
          mainBaseUrl: MAIN_BASE_URL,
          ssoBaseUrl: SSO_BASE_URL,
          homeLabel: "Log Request",
          active: active as "home" | "my-apps" | "applications" | "account",
        }),
        right: (
          <>
            <AppsMenu launcherHref={MAIN_BASE_URL} />
            <UserMenu
              name={me.name}
              email={me.email}
              role={roleLabel(local?.role ?? me.role)}
              signOutHref="/api/logout"
            >
              {showAccount && <a href={`${SSO_BASE_URL}/account`}>My Account</a>}
              {isSuperAdmin && (
                <>
                  <div className="iipe-dropdown-section">Admin Console</div>
                  <a href={`${MAIN_BASE_URL}/admin-console`}>Admin Console</a>
                </>
              )}
            </UserMenu>
          </>
        ),
      }}
      sidebarItems={items}
    >
      <SessionGuard channel="sanapp-logrequest-session" />
      <NotifBell initial={unreadCount} />
      {children}
    </PageShell>
  );
}

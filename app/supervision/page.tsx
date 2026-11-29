import { currentUser, listSsoUsers } from "@/lib/auth";
import { AppShell } from "@app/components/AppShell";
import { SupervisionClient } from "@app/components/SupervisionClient";
import { Breadcrumb } from "sanapp-common-ui";

export const dynamic = "force-dynamic";

export default async function SupervisionPage() {
  const me = await currentUser();
  if (!me) {
    return (
      <AppShell me={{ sub: "", username: "", name: "", email: "", role: "USER", primaryRole: "" }} active="supervision" sidebarItems={[]}>
        <p className="iipe-page-sub">Session not found.</p>
      </AppShell>
    );
  }

  const ssoUsers = await listSsoUsers();
  const session = {
    sub: me.ssoUserId ?? "",
    username: me.username,
    name: me.name,
    email: me.email ?? "",
    role: me.role,
    primaryRole: me.primaryRole ?? "",
  };

  return (
    <AppShell me={session} active="supervision" sidebarItems={[]}>
      <div className="mb-3">
        <Breadcrumb
          items={[
            { label: "Dashboard", href: "/" },
            { label: "Work Supervision" },
          ]}
        />
      </div>
      <h1 className="iipe-page-title">Work Supervision</h1>
      <p className="iipe-page-sub">
        Track, monitor, and comment on work assigned to you for supervision, or delegate supervision
        of your own work to specific colleagues or a designation.
      </p>
      <div className="mt-4">
        <SupervisionClient
          me={{ username: me.username, name: me.name, role: me.role }}
          ssoUsers={ssoUsers.map((u) => ({
            username: u.username,
            name: u.name,
            primaryRole: u.primaryRole,
          }))}
        />
      </div>
    </AppShell>
  );
}

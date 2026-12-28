import { currentUser } from "@/lib/auth";
import { AppShell } from "@app/components/AppShell";
import { NewTaskForm } from "@app/components/NewTaskForm";
import { Breadcrumb } from "sanapp-common-ui";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function NewTaskPage({
  searchParams,
}: {
  searchParams: Promise<{ parentId?: string }>;
}) {
  const me = await currentUser();
  if (!me) notFound();

  const sp = await searchParams;
  const [users, parentTasks] = await Promise.all([
    prisma.appUser.findMany({
      orderBy: { name: "asc" },
      select: { id: true, username: true, name: true, role: true },
    }),
    prisma.recurringTask.findMany({
      where: {
        parentTaskId: null,
        active: true,
        OR: [{ userId: me.id }, { assignees: { some: { userId: me.id } } }],
      },
      orderBy: { title: "asc" },
      select: { id: true, title: true },
    }),
  ]);

  const requestedParentId = typeof sp.parentId === "string" ? sp.parentId.trim() : "";
  const defaultParentId = parentTasks.some((p) => p.id === requestedParentId)
    ? requestedParentId
    : "";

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
      active="tasks"
      sidebarItems={[]}
    >
      <div className="mb-3">
        <Breadcrumb items={[{ label: "Dashboard", href: "/" }, { label: "My Tasks", href: "/tasks" }, { label: "New task" }]} />
      </div>
      <h1 className="iipe-page-title">
        {defaultParentId ? "New Sub-task" : "New Task"}
      </h1>
      <p className="iipe-page-sub">
        Create a main task (e.g. ERP Work) or a sub-task under an existing main task (e.g. Subject registration changes).
        Strict 2-level hierarchy: Main Task → Sub-task only.
      </p>
      <div className="mt-4 max-w-xl">
        <NewTaskForm
          users={users}
          meId={me.id}
          parentTasks={parentTasks}
          defaultParentId={defaultParentId}
          canTransfer={me.role === "POC" || me.role === "ADMIN"}
        />
      </div>
    </AppShell>
  );
}

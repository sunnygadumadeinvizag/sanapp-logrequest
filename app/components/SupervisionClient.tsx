"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiPath } from "sanapp-common-ui";
import { PRIMARY_ROLE_LABELS, PRIORITY_LABELS, STATUS_LABELS, fmtIstDateTime } from "@/lib/labels";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PaginationBar } from "./PaginationBar";
import { Loader2, Plus, Trash2, Users } from "lucide-react";

type SsoUser = { username: string; name: string; primaryRole: string };

type RuleRow = {
  id: string;
  subjectUser: { id: string; username: string; name: string; primaryRole: string | null; role: string };
  supervisorUser: { id: string; username: string; name: string; primaryRole: string | null; role: string } | null;
  supervisorRole: string | null;
  assignedBy: { id: string; username: string; name: string };
  note: string | null;
  createdAt: string;
};

type SupervisedRequest = {
  id: string;
  requestId: string;
  title: string;
  status: string;
  priority: string;
  category: { id: string; name: string } | null;
  subCategory: { id: string; name: string } | null;
  requestedBy: { id: string; username: string; name: string } | null;
  assignedPoc: { id: string; username: string; name: string } | null;
  updatedAt: string;
};

const DESIGNATIONS = [
  { value: "STAFF_TEACHING", label: PRIMARY_ROLE_LABELS.STAFF_TEACHING },
  { value: "STAFF_NON_TEACHING", label: PRIMARY_ROLE_LABELS.STAFF_NON_TEACHING },
  { value: "SCHOLAR", label: PRIMARY_ROLE_LABELS.SCHOLAR },
  { value: "STUDENT", label: PRIMARY_ROLE_LABELS.STUDENT },
  { value: "GUEST", label: PRIMARY_ROLE_LABELS.GUEST },
];

export function SupervisionClient({
  me,
  ssoUsers,
}: {
  me: { username: string; name: string; role: string };
  ssoUsers: SsoUser[];
}) {
  const isAdmin = me.role === "ADMIN";
  const [tab, setTab] = useState("work");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Rules
  const [mySupervisors, setMySupervisors] = useState<RuleRow[]>([]);
  const [allRules, setAllRules] = useState<RuleRow[]>([]);

  // Supervised Work list + filters + server pagination
  const [workRows, setWorkRows] = useState<SupervisedRequest[]>([]);
  const [workTotal, setWorkTotal] = useState(0);
  const [workPage, setWorkPage] = useState(1);
  const [workPageSize, setWorkPageSize] = useState(15);
  const [supervisedUsers, setSupervisedUsers] = useState<{ id: string; username: string; name: string }[]>([]);
  const [personId, setPersonId] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [workQuery, setWorkQuery] = useState("");

  // Form state — My Supervisors (delegating own work)
  const [pickSupUser, setPickSupUser] = useState("");
  const [selectedSupUsers, setSelectedSupUsers] = useState<SsoUser[]>([]);
  const [selfRole, setSelfRole] = useState("");
  const [selfNote, setSelfNote] = useState("");

  // Form state — Admin assignment
  const [adminSubject, setAdminSubject] = useState("");
  const [adminPickSup, setAdminPickSup] = useState("");
  const [adminSupUsers, setAdminSupUsers] = useState<SsoUser[]>([]);
  const [adminRole, setAdminRole] = useState("");
  const [adminNote, setAdminNote] = useState("");
  const [adminRuleFilter, setAdminRuleFilter] = useState("");
  const [adminRulePage, setAdminRulePage] = useState(1);
  const [adminRulePageSize, setAdminRulePageSize] = useState(15);

  const flash = (ok: boolean, text: string) => {
    setMsg(ok ? text : null);
    setErr(ok ? null : text);
    setTimeout(() => {
      setMsg(null);
      setErr(null);
    }, 4500);
  };

  const userOptions = useMemo(
    () =>
      ssoUsers.map((u) => ({
        value: u.username,
        label: `${u.name} (${u.username})`,
        description: PRIMARY_ROLE_LABELS[u.primaryRole] ?? u.primaryRole,
      })),
    [ssoUsers]
  );

  const loadRules = useCallback(async () => {
    const res = await fetch(apiPath("/api/supervision"), { cache: "no-store" });
    if (!res.ok) return;
    const d = await res.json();
    setMySupervisors(d.mySupervisors ?? []);
    setAllRules(d.allRules ?? []);
  }, []);

  const loadWork = useCallback(async () => {
    const qs = new URLSearchParams({
      page: String(workPage),
      limit: String(workPageSize),
    });
    if (personId) qs.set("personId", personId);
    if (statusFilter) qs.set("status", statusFilter);
    if (workQuery.trim()) qs.set("q", workQuery.trim());
    const res = await fetch(apiPath(`/api/supervision/work?${qs}`), { cache: "no-store" });
    if (!res.ok) return;
    const d = await res.json();
    setWorkRows(d.requests ?? []);
    setWorkTotal(d.total ?? 0);
    setSupervisedUsers(d.supervisedUsers ?? []);
  }, [workPage, workPageSize, personId, statusFilter, workQuery]);

  useEffect(() => {
    loadRules();
  }, [loadRules]);

  useEffect(() => {
    loadWork();
  }, [loadWork]);

  function addSelfSupUser(username: string) {
    setPickSupUser("");
    if (!username || username === me.username) return;
    const found = ssoUsers.find((u) => u.username === username);
    if (!found) return;
    setSelectedSupUsers((prev) =>
      prev.some((u) => u.username === username) ? prev : [...prev, found]
    );
  }

  function addAdminSupUser(username: string) {
    setAdminPickSup("");
    if (!username || username === adminSubject) return;
    const found = ssoUsers.find((u) => u.username === username);
    if (!found) return;
    setAdminSupUsers((prev) =>
      prev.some((u) => u.username === username) ? prev : [...prev, found]
    );
  }

  async function saveSelfSupervision(e: React.FormEvent) {
    e.preventDefault();
    if (selectedSupUsers.length === 0 && !selfRole) {
      flash(false, "Select at least one supervisor or a designation.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(apiPath("/api/supervision"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          supervisorUsernames: selectedSupUsers.map((u) => u.username),
          supervisorRole: selfRole || undefined,
          note: selfNote.trim() || undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        flash(false, d?.error ?? "Could not add supervisor");
        return;
      }
      flash(true, "Supervisor access saved");
      setSelectedSupUsers([]);
      setSelfRole("");
      setSelfNote("");
      await loadRules();
    } finally {
      setBusy(false);
    }
  }

  async function saveAdminSupervision(e: React.FormEvent) {
    e.preventDefault();
    if (!adminSubject) {
      flash(false, "Select the user whose work will be supervised.");
      return;
    }
    if (adminSupUsers.length === 0 && !adminRole) {
      flash(false, "Select at least one supervisor or a designation.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(apiPath("/api/supervision"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          subjectUsername: adminSubject,
          supervisorUsernames: adminSupUsers.map((u) => u.username),
          supervisorRole: adminRole || undefined,
          note: adminNote.trim() || undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        flash(false, d?.error ?? "Could not save admin supervision");
        return;
      }
      flash(true, "Supervision assigned");
      setAdminSupUsers([]);
      setAdminRole("");
      setAdminNote("");
      await loadRules();
    } finally {
      setBusy(false);
    }
  }

  async function removeRule(id: string) {
    setBusy(true);
    try {
      const res = await fetch(apiPath(`/api/supervision/${id}`), { method: "DELETE" });
      if (!res.ok) {
        flash(false, "Could not remove supervision rule");
        return;
      }
      flash(true, "Supervision rule removed");
      await loadRules();
      await loadWork();
    } finally {
      setBusy(false);
    }
  }

  const filteredAdminRules = useMemo(() => {
    const q = adminRuleFilter.trim().toLowerCase();
    if (!q) return allRules;
    return allRules.filter((r) =>
      [
        r.subjectUser.name,
        r.subjectUser.username,
        r.supervisorUser?.name ?? "",
        r.supervisorUser?.username ?? "",
        r.supervisorRole ?? "",
        r.note ?? "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [allRules, adminRuleFilter]);

  const pagedAdminRules = filteredAdminRules.slice(
    (adminRulePage - 1) * adminRulePageSize,
    adminRulePage * adminRulePageSize
  );

  return (
    <div className="space-y-4">
      {(msg || err) && (
        <div
          className={`rounded-md border px-3 py-2 text-sm ${
            err
              ? "border-red-300 bg-red-50 text-red-700"
              : "border-green-300 bg-green-50 text-green-700"
          }`}
        >
          {err ?? msg}
        </div>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="work">Supervised Work</TabsTrigger>
          <TabsTrigger value="mine">My Supervisors</TabsTrigger>
          {isAdmin && <TabsTrigger value="admin">Admin Supervision</TabsTrigger>}
        </TabsList>

        {/* Tab 1: Supervised Work */}
        <TabsContent value="work" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
            <div className="min-w-[200px] flex-1">
              <Label htmlFor="workSearch" className="mb-1.5 block text-xs font-medium text-muted-foreground">
                Search requests
              </Label>
              <Input
                id="workSearch"
                value={workQuery}
                onChange={(e) => {
                  setWorkQuery(e.target.value);
                  setWorkPage(1);
                }}
                placeholder="Request #, title, description..."
              />
            </div>
            <div className="min-w-[220px] sm:w-64">
              <Label htmlFor="supPerson" className="mb-1.5 block text-xs font-medium text-muted-foreground">
                Supervised user
              </Label>
              <SearchableSelect
                id="supPerson"
                value={personId}
                onValueChange={(v) => {
                  setPersonId(v);
                  setWorkPage(1);
                }}
                clearable
                options={supervisedUsers.map((u) => ({
                  value: u.id,
                  label: `${u.name} (${u.username})`,
                }))}
                placeholder="All supervised users"
                searchPlaceholder="Search person..."
              />
            </div>
            <div className="w-44">
              <Label htmlFor="supStatus" className="mb-1.5 block text-xs font-medium text-muted-foreground">
                Status
              </Label>
              <Select
                value={statusFilter || "__ALL__"}
                onValueChange={(v) => {
                  setStatusFilter(v === "__ALL__" ? "" : v);
                  setWorkPage(1);
                }}
              >
                <SelectTrigger id="supStatus">
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__ALL__">All statuses</SelectItem>
                  {Object.entries(STATUS_LABELS).map(([k, l]) => (
                    <SelectItem key={k} value={k}>
                      {l}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border bg-card">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                    <th className="p-3">Request</th>
                    <th className="p-3">Category</th>
                    <th className="p-3">Requester</th>
                    <th className="p-3">Assigned POC</th>
                    <th className="p-3">Priority</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Updated (IST)</th>
                  </tr>
                </thead>
                <tbody>
                  {workRows.map((r) => (
                    <tr key={r.id} className="border-b last:border-0 hover:bg-muted/30">
                      <td className="p-3">
                        <a
                          href={apiPath(`/requests/${r.id}`)}
                          className="font-semibold text-primary hover:underline"
                        >
                          {r.requestId}
                        </a>
                        <div className="font-medium">{r.title}</div>
                      </td>
                      <td className="p-3 text-muted-foreground">
                        {r.category?.name ?? "—"}
                        {r.subCategory ? ` / ${r.subCategory.name}` : ""}
                      </td>
                      <td className="p-3">{r.requestedBy?.name ?? "—"}</td>
                      <td className="p-3">{r.assignedPoc?.name ?? "In Queue"}</td>
                      <td className="p-3">{PRIORITY_LABELS[r.priority] ?? r.priority}</td>
                      <td className="p-3">
                        <Badge variant="outline">{STATUS_LABELS[r.status] ?? r.status}</Badge>
                      </td>
                      <td className="p-3 whitespace-nowrap text-xs text-muted-foreground">
                        {fmtIstDateTime(r.updatedAt)}
                      </td>
                    </tr>
                  ))}
                  {workRows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-muted-foreground">
                        No supervised requests found. Ask a team member or App Admin to enable work
                        supervision for you, or adjust your filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <PaginationBar
              total={workTotal}
              page={workPage}
              pageSize={workPageSize}
              onPageChange={setWorkPage}
              onPageSizeChange={setWorkPageSize}
              pageSizeOptions={[10, 15, 25, 50]}
            />
          </div>
        </TabsContent>

        {/* Tab 2: My Supervisors */}
        <TabsContent value="mine" className="mt-4 space-y-4">
          <form onSubmit={saveSelfSupervision} className="space-y-4 rounded-lg border bg-card p-4">
            <div>
              <h3 className="text-base font-semibold">Allow someone or a designation to supervise my work</h3>
              <p className="text-xs text-muted-foreground">
                Supervisors can track and monitor your requests, post comments, and receive App Notifications on activity.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="selfSupUser">Add specific user(s)</Label>
                <SearchableSelect
                  id="selfSupUser"
                  value={pickSupUser}
                  onValueChange={addSelfSupUser}
                  options={userOptions.filter((o) => o.value !== me.username)}
                  placeholder="Pick a user to add..."
                  searchPlaceholder="Search by name or username..."
                />
                {selectedSupUsers.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {selectedSupUsers.map((u) => (
                      <span
                        key={u.username}
                        className="inline-flex items-center gap-1 rounded-full border bg-slate-50 px-2.5 py-0.5 text-xs"
                      >
                        {u.name}
                        <button
                          type="button"
                          className="text-slate-500 hover:text-red-600"
                          onClick={() =>
                            setSelectedSupUsers((prev) =>
                              prev.filter((x) => x.username !== u.username)
                            )
                          }
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="selfSupRole">Or by designation / primary role</Label>
                <Select
                  value={selfRole || "__NONE__"}
                  onValueChange={(v) => setSelfRole(v === "__NONE__" ? "" : v)}
                >
                  <SelectTrigger id="selfSupRole">
                    <SelectValue placeholder="Optional designation" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__NONE__">None</SelectItem>
                    {DESIGNATIONS.map((d) => (
                      <SelectItem key={d.value} value={d.value}>
                        {d.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="selfNote">Note (optional)</Label>
                <Input
                  id="selfNote"
                  value={selfNote}
                  onChange={(e) => setSelfNote(e.target.value)}
                  placeholder="e.g. Supervising IT hardware tickets during leave / project oversight"
                />
              </div>
            </div>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />}
              Grant Supervision
            </Button>
          </form>

          <div className="overflow-hidden rounded-lg border bg-card">
            <div className="border-b px-4 py-3">
              <h3 className="text-sm font-semibold">Active supervisors for your work ({mySupervisors.length})</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                    <th className="p-3">Supervisor / Designation</th>
                    <th className="p-3">Added by</th>
                    <th className="p-3">Note</th>
                    <th className="p-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {mySupervisors.map((r) => (
                    <tr key={r.id} className="border-b last:border-0">
                      <td className="p-3 font-medium">
                        {r.supervisorUser ? (
                          <>
                            {r.supervisorUser.name}{" "}
                            <span className="text-xs font-normal text-muted-foreground">
                              (@{r.supervisorUser.username})
                            </span>
                          </>
                        ) : (
                          <span>
                            Designation:{" "}
                            {r.supervisorRole ? PRIMARY_ROLE_LABELS[r.supervisorRole] ?? r.supervisorRole : "—"}
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-muted-foreground">{r.assignedBy.name}</td>
                      <td className="p-3 text-muted-foreground">{r.note ?? "—"}</td>
                      <td className="p-3 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => removeRule(r.id)}
                          disabled={busy}
                          className="text-destructive hover:text-destructive"
                        >
                          <Trash2 className="mr-1 h-3.5 w-3.5" /> Remove
                        </Button>
                      </td>
                    </tr>
                  ))}
                  {mySupervisors.length === 0 && (
                    <tr>
                      <td colSpan={4} className="p-6 text-center text-muted-foreground">
                        Nobody is currently supervising your work.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </TabsContent>

        {/* Tab 3: Admin Supervision */}
        {isAdmin && (
          <TabsContent value="admin" className="mt-4 space-y-4">
            <form onSubmit={saveAdminSupervision} className="space-y-4 rounded-lg border bg-card p-4">
              <div>
                <h3 className="flex items-center gap-1.5 text-base font-semibold">
                  <Users className="h-4 w-4 text-primary" /> Assign supervision for a user
                </h3>
                <p className="text-xs text-muted-foreground">
                  Allow one or more supervisors (or a designation) to monitor, comment on, and get notifications for a user&apos;s work.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="adminSubject">User whose work will be supervised *</Label>
                  <SearchableSelect
                    id="adminSubject"
                    value={adminSubject}
                    onValueChange={setAdminSubject}
                    options={userOptions}
                    placeholder="Select target user..."
                    searchPlaceholder="Search user by name or username..."
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="adminSupUser">Add supervisor user(s)</Label>
                  <SearchableSelect
                    id="adminSupUser"
                    value={adminPickSup}
                    onValueChange={addAdminSupUser}
                    options={userOptions.filter((o) => o.value !== adminSubject)}
                    placeholder="Pick supervisor(s)..."
                    searchPlaceholder="Search by name or username..."
                  />
                  {adminSupUsers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {adminSupUsers.map((u) => (
                        <span
                          key={u.username}
                          className="inline-flex items-center gap-1 rounded-full border bg-slate-50 px-2.5 py-0.5 text-xs"
                        >
                          {u.name}
                          <button
                            type="button"
                            className="text-slate-500 hover:text-red-600"
                            onClick={() =>
                              setAdminSupUsers((prev) =>
                                prev.filter((x) => x.username !== u.username)
                              )
                            }
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="adminSupRole">Or supervisor designation</Label>
                  <Select
                    value={adminRole || "__NONE__"}
                    onValueChange={(v) => setAdminRole(v === "__NONE__" ? "" : v)}
                  >
                    <SelectTrigger id="adminSupRole">
                      <SelectValue placeholder="Optional designation" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__NONE__">None</SelectItem>
                      {DESIGNATIONS.map((d) => (
                        <SelectItem key={d.value} value={d.value}>
                          {d.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="adminNote">Note (optional)</Label>
                  <Input
                    id="adminNote"
                    value={adminNote}
                    onChange={(e) => setAdminNote(e.target.value)}
                    placeholder="Optional supervision note"
                  />
                </div>
              </div>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />}
                Assign Supervision
              </Button>
            </form>

            <div className="overflow-hidden rounded-lg border bg-card">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
                <h3 className="text-sm font-semibold">All Active Supervision Rules ({filteredAdminRules.length})</h3>
                <Input
                  value={adminRuleFilter}
                  onChange={(e) => {
                    setAdminRuleFilter(e.target.value);
                    setAdminRulePage(1);
                  }}
                  placeholder="Filter rules..."
                  className="h-8 w-64"
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                      <th className="p-3">Supervised User</th>
                      <th className="p-3">Supervisor / Designation</th>
                      <th className="p-3">Configured by</th>
                      <th className="p-3">Note</th>
                      <th className="p-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedAdminRules.map((r) => (
                      <tr key={r.id} className="border-b last:border-0">
                        <td className="p-3">
                          <span className="font-medium">{r.subjectUser.name}</span>{" "}
                          <span className="text-xs text-muted-foreground">(@{r.subjectUser.username})</span>
                        </td>
                        <td className="p-3">
                          {r.supervisorUser ? (
                            <>
                              {r.supervisorUser.name}{" "}
                              <span className="text-xs text-muted-foreground">(@{r.supervisorUser.username})</span>
                            </>
                          ) : (
                            <span>
                              Designation:{" "}
                              {r.supervisorRole ? PRIMARY_ROLE_LABELS[r.supervisorRole] ?? r.supervisorRole : "—"}
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-muted-foreground">{r.assignedBy.name}</td>
                        <td className="p-3 text-muted-foreground">{r.note ?? "—"}</td>
                        <td className="p-3 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => removeRule(r.id)}
                            disabled={busy}
                            className="text-destructive hover:text-destructive"
                          >
                            <Trash2 className="mr-1 h-3.5 w-3.5" /> Remove
                          </Button>
                        </td>
                      </tr>
                    ))}
                    {pagedAdminRules.length === 0 && (
                      <tr>
                        <td colSpan={5} className="p-6 text-center text-muted-foreground">
                          No active supervision rules found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                total={filteredAdminRules.length}
                page={adminRulePage}
                pageSize={adminRulePageSize}
                onPageChange={setAdminRulePage}
                onPageSizeChange={setAdminRulePageSize}
                pageSizeOptions={[10, 15, 25, 50]}
              />
            </div>
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

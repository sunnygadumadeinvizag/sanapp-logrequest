"use client";

import { useCallback, useEffect, useState } from "react";
import { apiPath } from "sanapp-common-ui";
import { PRIMARY_ROLE_LABELS } from "@/lib/labels";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Loader2, Plus, Trash2, ChevronDown, ChevronUp, UserPlus } from "lucide-react";

const ALL_ROLES = ["STAFF_TEACHING", "STAFF_NON_TEACHING", "STUDENT", "SCHOLAR", "GUEST"];

type Cat = {
  id: string;
  name: string;
  description: string | null;
  allowedRoles: string[];
  active: boolean;
  requireLocation: boolean;
  requireContactTime: boolean;
  requireContactPhone: boolean;
  directAssign: boolean;
  emailPocOnCreate: boolean;
  subCategories: {
    id: string;
    name: string;
    description: string | null;
    active: boolean;
    requireLocation: boolean;
    requireContactTime: boolean;
    requireContactPhone: boolean;
    directAssign: boolean;
    pocs: { id: string; name: string }[];
  }[];
  pocs: { id: string; name: string; username: string }[];
};

type SsoUser = { username: string; name: string; primaryRole: string };

export function AdminCategoriesClient({ initialCategories, ssoUsers }: { initialCategories: Cat[]; ssoUsers: SsoUser[] }) {
  const [cats, setCats] = useState<Cat[]>(initialCategories);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);

  // Assign-POC dialog state (primary role first, then pick by name).
  const [pocDialog, setPocDialog] = useState<{ catId: string; subId: string | null } | null>(null);
  const [pocRole, setPocRole] = useState("");
  const [pocUsername, setPocUsername] = useState("");
  const [pocOrder, setPocOrder] = useState("1");
  const [removePocTarget, setRemovePocTarget] = useState<string | null>(null);
  // New category / sub-category name — in-app modal instead of window.prompt().
  const [nameDialog, setNameDialog] = useState<{ kind: "category" | "sub"; catId?: string } | null>(null);
  const [nameValue, setNameValue] = useState("");

  const flash = (ok: boolean, t: string) => {
    setMsg(ok ? t : null);
    setErr(ok ? null : t);
    setTimeout(() => {
      setMsg(null);
      setErr(null);
    }, 4000);
  };

  const save = useCallback(async (id: string, patch: any) => {
    setBusy(true);
    try {
      const res = await fetch(apiPath(`/api/categories/${id}`), {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      });
      const d = await res.json();
      if (!res.ok) {
        flash(false, d?.error ?? "Save failed");
        return;
      }
      flash(true, "Saved");
      const r = await fetch(apiPath("/api/categories"), { cache: "no-store" });
      const data = await r.json();
      setCats(data.categories);
    } finally {
      setBusy(false);
    }
  }, []);

  async function addCategory(rawName: string) {
    const name = rawName.trim();
    if (!name) return;
    setBusy(true);
    try {
      const res = await fetch(apiPath("/api/categories"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const d = await res.json();
      if (!res.ok) {
        flash(false, d?.error ?? "Could not create category");
        return;
      }
      const r = await fetch(apiPath("/api/categories"), { cache: "no-store" });
      setCats((await r.json()).categories);
      flash(true, "Category created");
    } finally {
      setBusy(false);
    }
  }

  async function addSub(catId: string, rawName: string) {
    const name = rawName.trim();
    if (!name) return;
    const cat = cats.find((c) => c.id === catId);
    await save(catId, {
      subCategories: [
        ...(cat?.subCategories ?? []).map((s) => ({
          name: s.name,
          description: s.description,
          active: s.active,
          requireLocation: s.requireLocation,
          requireContactTime: s.requireContactTime,
          requireContactPhone: s.requireContactPhone,
        })),
        { name },
      ],
    });
    const r = await fetch(apiPath("/api/categories"), { cache: "no-store" });
    setCats((await r.json()).categories);
  }

  /** Open the name dialog — for a new category (no catId) or a new sub-category (with catId). */
  function openNameDialog(kind: "category" | "sub", catId?: string) {
    setNameValue("");
    setNameDialog({ kind, catId });
  }

  /** Creates the category/sub-category, keeping the dialog open (with a spinner) while pending. */
  async function submitName() {
    const target = nameDialog;
    const name = nameValue.trim();
    if (!target || !name || busy) return;
    if (target.kind === "category") await addCategory(name);
    else if (target.catId) await addSub(target.catId, name);
    setNameDialog(null);
  }

  function openAssignPoc(catId: string, subId: string | null) {
    setPocRole("");
    setPocUsername("");
    setPocOrder("1");
    setPocDialog({ catId, subId });
  }

  async function assignPoc() {
    if (!pocDialog || !pocUsername.trim()) return;
    setBusy(true);
    try {
      const res = await fetch(apiPath("/api/admin/pocs"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          username: pocUsername.trim(),
          categoryId: pocDialog.catId,
          subCategoryId: pocDialog.subId,
          queueOrder: Number(pocOrder) || 1,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        flash(false, d?.error ?? "Could not assign POC");
        return;
      }
      flash(true, "POC assigned");
      setPocDialog(null);
      const r = await fetch(apiPath("/api/categories"), { cache: "no-store" });
      setCats((await r.json()).categories);
    } finally {
      setBusy(false);
    }
  }

  async function removePoc(pocId: string) {
    setBusy(true);
    try {
      await fetch(apiPath(`/api/admin/pocs/${pocId}`), { method: "DELETE" });
      flash(true, "POC removed");
      const r = await fetch(apiPath("/api/categories"), { cache: "no-store" });
      setCats((await r.json()).categories);
    } finally {
      setBusy(false);
    }
  }

  const FIELD_LABELS: { key: "requireLocation" | "requireContactTime" | "requireContactPhone"; label: string }[] = [
    { key: "requireLocation", label: "Location" },
    { key: "requireContactTime", label: "Available to contact" },
    { key: "requireContactPhone", label: "Phone number" },
  ];

  function toggleRequire(catId: string, key: "requireLocation" | "requireContactTime" | "requireContactPhone") {
    const cat = cats.find((c) => c.id === catId);
    if (!cat) return;
    const next = !cat[key];
    save(catId, { [key]: next });
    setCats((cs) => cs.map((c) => (c.id === catId ? { ...c, [key]: next } : c)));
  }

  function toggleSubRequire(catId: string, subId: string, key: "requireLocation" | "requireContactTime" | "requireContactPhone") {
    const cat = cats.find((c) => c.id === catId);
    if (!cat) return;
    const nextSubs = cat.subCategories.map((s) =>
      s.id === subId ? { ...s, [key]: !s[key] } : s
    );
    save(catId, {
      subCategories: nextSubs.map((s) => ({
        name: s.name,
        description: s.description,
        active: s.active,
        requireLocation: s.requireLocation,
        requireContactTime: s.requireContactTime,
        requireContactPhone: s.requireContactPhone,
        directAssign: s.directAssign,
      })),
    });
    setCats((cs) => cs.map((c) => (c.id === catId ? { ...c, subCategories: nextSubs } : c)));
  }

  function toggleDirect(catId: string) {
    const cat = cats.find((c) => c.id === catId);
    if (!cat) return;
    const next = !cat.directAssign;
    save(catId, { directAssign: next });
    setCats((cs) => cs.map((c) => (c.id === catId ? { ...c, directAssign: next } : c)));
  }

  function toggleEmailPoc(catId: string) {
    const cat = cats.find((c) => c.id === catId);
    if (!cat) return;
    const next = !cat.emailPocOnCreate;
    save(catId, { emailPocOnCreate: next });
    setCats((cs) => cs.map((c) => (c.id === catId ? { ...c, emailPocOnCreate: next } : c)));
  }

  function toggleSubDirect(catId: string, subId: string) {
    const cat = cats.find((c) => c.id === catId);
    if (!cat) return;
    const nextSubs = cat.subCategories.map((s) =>
      s.id === subId ? { ...s, directAssign: !s.directAssign } : s
    );
    save(catId, {
      subCategories: nextSubs.map((s) => ({
        name: s.name,
        description: s.description,
        active: s.active,
        requireLocation: s.requireLocation,
        requireContactTime: s.requireContactTime,
        requireContactPhone: s.requireContactPhone,
        directAssign: s.directAssign,
      })),
    });
    setCats((cs) => cs.map((c) => (c.id === catId ? { ...c, subCategories: nextSubs } : c)));
  }

  function toggleRole(catId: string, role: string) {
    const cat = cats.find((c) => c.id === catId);
    if (!cat) return;
    const has = cat.allowedRoles.includes(role);
    const next = has ? cat.allowedRoles.filter((r) => r !== role) : [...cat.allowedRoles, role];
    save(catId, { allowedRoles: next });
    setCats((cs) => cs.map((c) => (c.id === catId ? { ...c, allowedRoles: next } : c)));
  }

  // Accepting-requests toggles (category-level and per sub-category).
  function toggleActive(catId: string) {
    const cat = cats.find((c) => c.id === catId);
    if (!cat) return;
    const next = !cat.active;
    save(catId, { active: next });
    setCats((cs) => cs.map((c) => (c.id === catId ? { ...c, active: next } : c)));
  }

  function toggleSubActive(catId: string, subId: string) {
    const cat = cats.find((c) => c.id === catId);
    if (!cat) return;
    const nextSubs = cat.subCategories.map((s) =>
      s.id === subId ? { ...s, active: !s.active } : s
    );
    save(catId, {
      subCategories: nextSubs.map((s) => ({
        name: s.name,
        description: s.description,
        active: s.active,
        requireLocation: s.requireLocation,
        requireContactTime: s.requireContactTime,
        requireContactPhone: s.requireContactPhone,
        directAssign: s.directAssign,
      })),
    });
    setCats((cs) => cs.map((c) => (c.id === catId ? { ...c, subCategories: nextSubs } : c)));
  }

  const assignableUsers = pocRole
    ? ssoUsers.filter((u) => u.primaryRole === pocRole)
    : ssoUsers;

  return (
    <div className="space-y-4">
      {(msg || err) && (
        <div className={`rounded-md border px-3 py-2 text-sm ${err ? "border-red-300 bg-red-50 text-red-700" : "border-green-300 bg-green-50 text-green-700"}`}>
          {err ?? msg}
        </div>
      )}

      <Button size="sm" onClick={() => openNameDialog("category")} disabled={busy}>
        <Plus className="mr-1 h-4 w-4" /> Add category
      </Button>

      <div className="space-y-3">
        {cats.map((c) => {
          const open = expanded[c.id];
          return (
            <div key={c.id} className={`rounded-lg border bg-card ${c.active ? "" : "opacity-80"}`}>
              <div className="flex items-center justify-between gap-2 p-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold">{c.name}</p>
                    {c.active ? (
                      <span className="rounded-full border border-green-300 bg-green-50 px-2 py-0.5 text-[10px] font-medium text-green-700">
                        Accepting requests
                      </span>
                    ) : (
                      <span className="rounded-full border border-red-300 bg-red-50 px-2 py-0.5 text-[10px] font-medium text-red-700">
                        Not accepting requests
                      </span>
                    )}
                  </div>
                  {c.description && <p className="text-xs text-muted-foreground">{c.description}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    variant={c.active ? "outline" : "default"}
                    size="sm"
                    onClick={() => toggleActive(c.id)}
                    disabled={busy}
                    title={c.active ? "Stop accepting new requests for this category" : "Accept new requests for this category again"}
                  >
                    {c.active ? "Stop accepting" : "Accept requests"}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setExpanded((e) => ({ ...e, [c.id]: !e[c.id] }))}>
                    {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </Button>
                </div>
              </div>

              {open && (
                <div className="space-y-3 border-t p-3">
                  {/* Who may raise */}
                  <div>
                    <p className="mb-1 text-xs font-semibold text-muted-foreground">Who may raise requests</p>
                    <div className="flex flex-wrap gap-1">
                      {ALL_ROLES.map((role) => {
                        const on = c.allowedRoles.includes(role);
                        return (
                          <button
                            key={role}
                            onClick={() => toggleRole(c.id, role)}
                            className={`rounded-full border px-2 py-0.5 text-xs ${on ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground"}`}
                          >
                            {PRIMARY_ROLE_LABELS[role] ?? role}
                          </button>
                        );
                      })}
                      <span className="ml-1 self-center text-[10px] text-muted-foreground">
                        {c.allowedRoles.length === 0 ? "(none selected = everyone)" : ""}
                      </span>
                    </div>
                  </div>

                  {/* Required fields when raising a request */}
                  <div>
                    <p className="mb-1 text-xs font-semibold text-muted-foreground">Required when raising a request</p>
                    <div className="flex flex-wrap gap-2">
                      {FIELD_LABELS.map((f) => {
                        const on = c[f.key];
                        return (
                          <button
                            key={f.key}
                            type="button"
                            onClick={() => toggleRequire(c.id, f.key)}
                            disabled={busy}
                            className={`rounded-full border px-2 py-0.5 text-xs ${on ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground"}`}
                          >
                            {on ? "✓ " : ""}{f.label}
                          </button>
                        );
                      })}
                      <span className="ml-1 self-center text-[10px] text-muted-foreground">
                        {c.requireLocation || c.requireContactTime || c.requireContactPhone ? "" : "(nothing required)"}
                      </span>
                    </div>
                  </div>

                  {/* Direct-assign (raised against a person) */}
                  <div>
                    <p className="mb-1 text-xs font-semibold text-muted-foreground">Assignment mode</p>
                    <button
                      type="button"
                      onClick={() => toggleDirect(c.id)}
                      disabled={busy}
                      className={`rounded-full border px-2 py-0.5 text-xs ${c.directAssign ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground"}`}
                    >
                      {c.directAssign ? "✓ " : ""}Raised directly against a user (any app user)
                    </button>
                    {c.directAssign && (
                      <p className="mt-1 text-[10px] text-muted-foreground">
                        Requests in this category are assigned straight to the selected person (FIFO by age) — no POC queue.
                      </p>
                    )}
                    <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                      <Checkbox
                        checked={c.emailPocOnCreate}
                        onCheckedChange={() => toggleEmailPoc(c.id)}
                        disabled={busy}
                      />
                      <span>
                        Email POC(s) automatically when a new request is created (even while unassigned in queue)
                      </span>
                    </label>
                  </div>

                  {/* Category POCs */}
                  <div>
                    <p className="mb-1 text-xs font-semibold text-muted-foreground">Category POCs (queue order)</p>
                    <div className="space-y-1">
                      {c.pocs.map((p) => (
                        <div key={p.id} className="flex items-center justify-between rounded-md border px-2 py-1 text-sm">
                          <span>{p.name} <span className="text-xs text-muted-foreground">(@{p.username})</span></span>
                          <button onClick={() => setRemovePocTarget(p.id)} className="text-muted-foreground hover:text-red-600" title="Remove POC">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                      <Button variant="outline" size="sm" onClick={() => openAssignPoc(c.id, null)} disabled={busy}>
                        <UserPlus className="mr-1 h-3 w-3" /> Assign POC
                      </Button>
                    </div>
                  </div>

                  {/* Sub-categories */}
                  <div>
                    <p className="mb-1 text-xs font-semibold text-muted-foreground">Sub-categories</p>
                    <div className="space-y-1">
                      {c.subCategories.map((s) => (
                        <div key={s.id} className={`rounded-md border px-2 py-1 text-sm ${s.active ? "" : "opacity-75"}`}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex min-w-0 flex-wrap items-center gap-1.5 font-medium">
                              {s.name}
                              {s.active ? (
                                <span className="rounded-full border border-green-300 bg-green-50 px-1.5 py-px text-[10px] font-medium text-green-700">On</span>
                              ) : (
                                <span className="rounded-full border border-red-300 bg-red-50 px-1.5 py-px text-[10px] font-medium text-red-700">Off</span>
                              )}
                            </span>
                            <span className="flex shrink-0 items-center gap-1">
                              <Button
                                variant={s.active ? "ghost" : "outline"}
                                size="sm"
                                className="h-6 px-2 text-[11px]"
                                onClick={() => toggleSubActive(c.id, s.id)}
                                disabled={busy}
                                title={s.active ? "Stop accepting requests for this sub-category" : "Accept requests for this sub-category again"}
                              >
                                {s.active ? "Stop" : "Accept"}
                              </Button>
                              <Button variant="outline" size="sm" className="h-6 px-2 text-[11px]" onClick={() => openAssignPoc(c.id, s.id)} disabled={busy}>
                                <Plus className="mr-1 h-3 w-3" /> POC
                              </Button>
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {FIELD_LABELS.map((f) => {
                              const on = s[f.key];
                              return (
                                <button
                                  key={f.key}
                                  type="button"
                                  onClick={() => toggleSubRequire(c.id, s.id, f.key)}
                                  disabled={busy}
                                  className={`rounded-full border px-2 py-0.5 text-[10px] ${on ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground"}`}
                                  title="Toggle requirement for this sub-category"
                                >
                                  {on ? "✓ " : ""}{f.label}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              onClick={() => toggleSubDirect(c.id, s.id)}
                              disabled={busy}
                              className={`rounded-full border px-2 py-0.5 text-[10px] ${s.directAssign ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground"}`}
                              title="Raise directly against a user for this sub-category"
                            >
                              {s.directAssign ? "✓ " : ""}Direct to user
                            </button>
                          </div>
                          {s.pocs.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {s.pocs.map((p) => (
                                <span key={p.id} className="rounded-full bg-muted px-2 py-0.5 text-[11px]">
                                  {p.name} ×
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                      <Button variant="outline" size="sm" onClick={() => openNameDialog("sub", c.id)} disabled={busy}>
                        <Plus className="mr-1 h-3 w-3" /> Add sub-category
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Assign POC dialog — pick a primary role, then a person by name */}
      <Dialog open={pocDialog !== null} onOpenChange={(o) => !o && setPocDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Assign a POC</DialogTitle>
            <DialogDescription>
              Choose the person&apos;s primary role first, then select them by name. The platform role (POC/Admin/User) is not used here.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="poc-role">Primary role (SSO)</Label>
              <Select value={pocRole || undefined} onValueChange={(v) => { setPocRole(v); setPocUsername(""); }}>
                <SelectTrigger id="poc-role">
                  <SelectValue placeholder="Select a primary role" />
                </SelectTrigger>
                <SelectContent>
                  {ALL_ROLES.map((r) => (
                    <SelectItem key={r} value={r}>{PRIMARY_ROLE_LABELS[r] ?? r}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="poc-user">Person by name</Label>
              {ssoUsers.length > 0 ? (
                <SearchableSelect
                  id="poc-user"
                  value={pocUsername}
                  onValueChange={setPocUsername}
                  options={assignableUsers.map((u) => ({
                    value: u.username,
                    label: `${u.name} (${u.username})`,
                    keywords: u.primaryRole,
                  }))}
                  placeholder={pocRole ? "Select a person" : "Choose a primary role first"}
                  searchPlaceholder="Type a name or username…"
                  emptyText={pocRole ? "No users found for this role" : "Choose a primary role first"}
                />
              ) : (
                <Input
                  id="poc-user"
                  placeholder="SSO username (e.g. sanyasi)"
                  value={pocUsername}
                  onChange={(e) => setPocUsername(e.target.value)}
                />
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="poc-order">Queue order (1 = first, first come first served)</Label>
              <Input
                id="poc-order"
                type="number"
                min={1}
                value={pocOrder}
                onChange={(e) => setPocOrder(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPocDialog(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={assignPoc} disabled={busy || !pocUsername.trim()}>
              {busy ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <UserPlus className="mr-1 h-3 w-3" />} Assign POC
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Remove POC confirmation — in-app modal instead of window.confirm() */}
      <ConfirmDialog
        open={removePocTarget !== null}
        onOpenChange={(o) => !o && setRemovePocTarget(null)}
        title="Remove this POC assignment?"
        description="They will no longer receive requests from this queue."
        confirmLabel="Remove"
        destructive
        busy={busy}
        onConfirm={async () => {
          if (removePocTarget) await removePoc(removePocTarget);
          setRemovePocTarget(null);
        }}
      />

      {/* New category / sub-category name — in-app modal instead of window.prompt() */}
      <Dialog
        open={nameDialog !== null}
        onOpenChange={(o) => {
          if (!o && !busy) setNameDialog(null);
        }}
      >
        <DialogContent className="sm:max-w-md" onInteractOutside={(e) => busy && e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>{nameDialog?.kind === "sub" ? "New sub-category" : "New category"}</DialogTitle>
            <DialogDescription>
              {nameDialog?.kind === "sub"
                ? "Added under this category. You can rename, reorder or switch it off later."
                : "Shown to users when they raise a request. You choose which primary roles may use it below."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="new-name">Name</Label>
            <Input
              id="new-name"
              autoFocus
              placeholder={nameDialog?.kind === "sub" ? "e.g. Plumbing" : "e.g. IT Hardware"}
              value={nameValue}
              onChange={(e) => setNameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void submitName();
                }
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNameDialog(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={submitName} disabled={busy || !nameValue.trim()}>
              {busy ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Plus className="mr-1 h-3 w-3" />} Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

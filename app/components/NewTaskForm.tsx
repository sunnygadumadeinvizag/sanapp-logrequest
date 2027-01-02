"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { apiPath } from "sanapp-common-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DatePicker } from "./DatePicker";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Loader2, Search } from "lucide-react";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "", "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const RECURRENCES: { value: string; label: string }[] = [
  { value: "OPEN", label: "Open task / User story (add effort logs until closed)" },
  { value: "ONE_TIME", label: "One-time (optional due date)" },
  { value: "DAILY", label: "Daily" },
  { value: "WEEKLY", label: "Weekly" },
  { value: "MONTHLY", label: "Monthly" },
  { value: "QUARTERLY", label: "Quarterly" },
  { value: "HALF_YEARLY", label: "Half-yearly" },
  { value: "YEARLY", label: "Yearly" },
];

type UserOption = { id: string; username: string; name: string; role: string };

export function NewTaskForm({
  users,
  meId,
  parentTasks = [],
  defaultParentId = "",
  canTransfer = false,
}: {
  users: UserOption[];
  meId: string;
  parentTasks?: { id: string; title: string }[];
  defaultParentId?: string;
  canTransfer?: boolean;
}) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [parentTaskId, setParentTaskId] = useState(defaultParentId);
  const [description, setDescription] = useState("");
  const [recurrence, setRecurrence] = useState("OPEN");
  const [weekday, setWeekday] = useState("1");
  const [dayOfMonth, setDayOfMonth] = useState("1");
  const [monthOfYear, setMonthOfYear] = useState(String(new Date().getMonth() + 1));
  const [anchorMonth, setAnchorMonth] = useState(String(new Date().getMonth() + 1));
  const [specificDate, setSpecificDate] = useState("");
  const [transferOwnership, setTransferOwnership] = useState(false);
  const [ownerUserId, setOwnerUserId] = useState("");
  const [assignOthers, setAssignOthers] = useState(false);
  const [addViewers, setAddViewers] = useState(false);
  const [specifyRequesters, setSpecifyRequesters] = useState(false);
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [viewerIds, setViewerIds] = useState<string[]>([]);
  const [requesterIds, setRequesterIds] = useState<string[]>([meId]);
  const [assigneeSearch, setAssigneeSearch] = useState("");
  const [viewerSearch, setViewerSearch] = useState("");
  const [requesterSearch, setRequesterSearch] = useState("");
  const [reminder, setReminder] = useState(false);
  const [reminderTime, setReminderTime] = useState("09:00");
  const [excludeFromWorkHours, setExcludeFromWorkHours] = useState(false);
  const [isEvent, setIsEvent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const others = useMemo(() => users.filter((u) => u.id !== meId), [users, meId]);

  const filteredAssignees = useMemo(() => {
    const base = transferOwnership && ownerUserId
      ? others.filter((u) => u.id !== ownerUserId)
      : others;
    const q = assigneeSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (u) => u.name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q)
    );
  }, [others, assigneeSearch, transferOwnership, ownerUserId]);

  const filteredViewers = useMemo(() => {
    const q = viewerSearch.trim().toLowerCase();
    if (!q) return others;
    return others.filter(
      (u) => u.name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q)
    );
  }, [others, viewerSearch]);

  const filteredRequesters = useMemo(() => {
    const q = requesterSearch.trim().toLowerCase();
    if (!q) return others;
    return others.filter(
      (u) => u.name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q)
    );
  }, [others, requesterSearch]);

  function toggleAssignee(id: string) {
    setAssigneeIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  function toggleViewer(id: string) {
    setViewerIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  function toggleRequester(id: string) {
    setRequesterIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError("Title is required.");
      return;
    }
    if (transferOwnership && !ownerUserId) {
      setError("Please select the user to transfer this task to.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(apiPath("/api/tasks"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || undefined,
          recurrence,
          weekday: recurrence === "WEEKLY" ? Number(weekday) : undefined,
          dayOfMonth: ["MONTHLY", "QUARTERLY", "HALF_YEARLY", "YEARLY"].includes(recurrence)
            ? Number(dayOfMonth)
            : undefined,
          monthOfYear: recurrence === "YEARLY" ? Number(monthOfYear) : undefined,
          anchorMonth:
            recurrence === "QUARTERLY" || recurrence === "HALF_YEARLY"
              ? Number(anchorMonth)
              : undefined,
          specificDate:
            (recurrence === "ONE_TIME" || recurrence === "OPEN") && specificDate
              ? specificDate
              : undefined,
          transferOwnership: canTransfer && transferOwnership,
          ownerUserId: canTransfer && transferOwnership ? ownerUserId : undefined,
          assigneeIds: transferOwnership
            ? assigneeIds.filter((id) => id !== ownerUserId)
            : assigneeIds,
          viewerIds,
          requesterIds,
          reminderEnabled: reminder,
          reminderTime: reminder ? reminderTime : undefined,
          excludeFromWorkHours: isEvent || excludeFromWorkHours,
          isEvent,
          parentTaskId: parentTaskId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error ?? "Could not create the task.");
        return;
      }
      router.push("/tasks");
      router.refresh();
    } catch {
      setError("Network error — please try again.");
    } finally {
      setBusy(false);
    }
  }

  const showDay = ["MONTHLY", "QUARTERLY", "HALF_YEARLY", "YEARLY"].includes(recurrence);

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && (
        <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="title">Title *</Label>
        <Input
          id="title"
          placeholder={
            parentTaskId
              ? "e.g. Subject registration changes, Configuration"
              : "e.g. ERP Work, Lab calibration, Server audit"
          }
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>

      <div className="space-y-1.5">
        <Label>Main task (optional — leave blank to create a Main task)</Label>
        <SearchableSelect
          value={parentTaskId}
          onValueChange={setParentTaskId}
          options={[
            { value: "", label: "None — create as Main task" },
            ...parentTasks.map((pt) => ({ value: pt.id, label: pt.title })),
          ]}
          placeholder="None — create as Main task"
          searchPlaceholder="Search main tasks..."
        />
        <p className="text-xs text-muted-foreground">
          Two levels only: Main Task → Sub-task. Effort logged under a sub-task automatically rolls up to its main task totals in Reports &amp; Hours.
        </p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="desc">Description</Label>
        <Textarea
          id="desc"
          rows={3}
          placeholder="Optional details about what this task involves"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label>Schedule / Repeats</Label>
          <SearchableSelect
            value={recurrence}
            onValueChange={(v) => {
              setRecurrence(v);
              if (v !== "OPEN" && v !== "ONE_TIME") setReminder(true);
            }}
            options={RECURRENCES}
            placeholder="Select schedule..."
            searchPlaceholder="Search schedule..."
          />
        </div>

        {recurrence === "WEEKLY" && (
          <div className="space-y-1.5">
            <Label>Day of week</Label>
            <SearchableSelect
              value={weekday}
              onValueChange={setWeekday}
              options={DAY_NAMES.map((d, i) => ({ value: String(i), label: d }))}
              placeholder="Select day..."
              searchPlaceholder="Search day..."
            />
          </div>
        )}

        {(recurrence === "OPEN" || recurrence === "ONE_TIME") && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="specific-date">Due date (optional)</Label>
              {specificDate && (
                <button
                  type="button"
                  className="text-xs text-primary hover:underline"
                  onClick={() => setSpecificDate("")}
                >
                  Clear date
                </button>
              )}
            </div>
            <DatePicker
              id="specific-date"
              value={specificDate}
              onChange={setSpecificDate}
              placeholder="No due date (optional)"
              className="h-9 w-full"
            />
            <p className="text-xs text-muted-foreground">
              Leave blank if this task has no definite time or due date.
            </p>
          </div>
        )}

        {showDay && (
          <div className="space-y-1.5">
            <Label htmlFor="dom">Day of month (1–31)</Label>
            <Input
              id="dom"
              type="number"
              min={1}
              max={31}
              value={dayOfMonth}
              onChange={(e) => setDayOfMonth(e.target.value)}
            />
          </div>
        )}

        {recurrence === "YEARLY" && (
          <div className="space-y-1.5">
            <Label>Month</Label>
            <SearchableSelect
              value={monthOfYear}
              onValueChange={setMonthOfYear}
              options={MONTHS.slice(1).map((m, i) => ({ value: String(i + 1), label: m }))}
              placeholder="Select month..."
              searchPlaceholder="Search month..."
            />
          </div>
        )}

        {(recurrence === "QUARTERLY" || recurrence === "HALF_YEARLY") && (
          <div className="space-y-1.5">
            <Label>Cycle starts in</Label>
            <SearchableSelect
              value={anchorMonth}
              onValueChange={setAnchorMonth}
              options={MONTHS.slice(1).map((m, i) => ({ value: String(i + 1), label: m }))}
              placeholder="Select month..."
              searchPlaceholder="Search month..."
            />
            <p className="text-xs text-muted-foreground">
              {recurrence === "QUARTERLY"
                ? "Quarterly runs every 3 months from this month."
                : "Half-yearly runs every 6 months from this month."}
            </p>
          </div>
        )}
      </div>

      {canTransfer && others.length > 0 && (
        <div className="space-y-3 rounded-lg border border-primary/25 bg-primary/5 p-3">
          <label className="flex cursor-pointer items-start gap-2.5 text-sm font-medium">
            <Checkbox
              checked={transferOwnership}
              onCheckedChange={(v) => {
                const next = v === true;
                setTransferOwnership(next);
                if (next) {
                  setRequesterIds((ids) => ids.filter((id) => id !== meId));
                } else {
                  setOwnerUserId("");
                  setRequesterIds((ids) => (ids.length === 0 ? [meId] : ids));
                }
              }}
              className="mt-0.5"
            />
            <span>
              Transfer task completely to another user (do not assign to myself)
              <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                The selected user becomes the sole owner and creator of this task. It will not appear in your own My Tasks or due counts unless you add yourself as a requester or viewer.
              </span>
            </span>
          </label>
          {transferOwnership && (
            <div className="space-y-1.5">
              <Label htmlFor="owner-user" className="text-xs font-medium">
                Transfer ownership to (Primary Owner) *
              </Label>
              <SearchableSelect
                id="owner-user"
                value={ownerUserId}
                onValueChange={(v) => {
                  setOwnerUserId(v);
                  setAssigneeIds((ids) => ids.filter((id) => id !== v));
                }}
                options={others.map((u) => ({
                  value: u.id,
                  label: `${u.name} (@${u.username})`,
                  description: u.role,
                }))}
                placeholder="Select the user who will own this task..."
                searchPlaceholder="Search by name or username..."
                emptyText="No matching users"
              />
            </div>
          )}
        </div>
      )}

      <div className="space-y-3 rounded-lg border p-3">
        <label className="flex cursor-pointer items-start gap-2.5 text-sm font-medium">
          <Checkbox
            checked={assignOthers}
            onCheckedChange={(v) => {
              const next = v === true;
              setAssignOthers(next);
              if (!next) {
                setAssigneeIds([]);
                setAssigneeSearch("");
              }
            }}
            className="mt-0.5"
          />
          <span>
            {transferOwnership ? "Additional assignees (optional)" : "Assign to"}
            <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
              Assigned people (and you, the creator) can each log time and comments for this task.
              Leave unchecked to keep it a personal task.
            </span>
          </span>
        </label>
        {assignOthers && (
          <div>
            {others.length > 0 && (
              <div className="relative mb-2">
                <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
                <Input
                  value={assigneeSearch}
                  onChange={(e) => setAssigneeSearch(e.target.value)}
                  placeholder="Search users to assign…"
                  className="h-8 pl-8 text-xs"
                />
              </div>
            )}
            {filteredAssignees.length === 0 ? (
              <p className="text-sm text-muted-foreground">No matching users.</p>
            ) : (
              <div className="max-h-44 space-y-1.5 overflow-y-auto">
                {filteredAssignees.map((u) => (
                  <label
                    key={u.id}
                    className="flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 text-sm hover:bg-muted/40"
                  >
                    <Checkbox
                      checked={assigneeIds.includes(u.id)}
                      onCheckedChange={() => toggleAssignee(u.id)}
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {u.name}{" "}
                      <span className="text-xs text-muted-foreground">
                        (@{u.username} · {u.role})
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            {assigneeIds.length > 0 && (
              <p className="mt-2 text-xs text-primary">
                {assigneeIds.length} assignee{assigneeIds.length === 1 ? "" : "s"} selected
              </p>
            )}
          </div>
        )}
      </div>

      <div className="space-y-3 rounded-lg border p-3">
        <label className="flex cursor-pointer items-start gap-2.5 text-sm font-medium">
          <Checkbox
            checked={addViewers}
            onCheckedChange={(v) => {
              const next = v === true;
              setAddViewers(next);
              if (!next) {
                setViewerIds([]);
                setViewerSearch("");
              }
            }}
            className="mt-0.5"
          />
          <span>
            Viewers (optional)
            <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
              Add people who can view all work, logged hours, comments, and attachments on this task
              (even for personal tasks), without being required to log hours themselves.
            </span>
          </span>
        </label>
        {addViewers && (
          <div>
            {others.length > 0 && (
              <div className="relative mb-2">
                <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
                <Input
                  value={viewerSearch}
                  onChange={(e) => setViewerSearch(e.target.value)}
                  placeholder="Search users to add as viewers…"
                  className="h-8 pl-8 text-xs"
                />
              </div>
            )}
            {filteredViewers.length === 0 ? (
              <p className="text-sm text-muted-foreground">No matching users.</p>
            ) : (
              <div className="max-h-44 space-y-1.5 overflow-y-auto">
                {filteredViewers.map((u) => (
                  <label
                    key={u.id}
                    className="flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 text-sm hover:bg-muted/40"
                  >
                    <Checkbox
                      checked={viewerIds.includes(u.id)}
                      onCheckedChange={() => toggleViewer(u.id)}
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {u.name}{" "}
                      <span className="text-xs text-muted-foreground">
                        (@{u.username} · {u.role})
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            {viewerIds.length > 0 && (
              <p className="mt-2 text-xs text-primary">
                {viewerIds.length} viewer{viewerIds.length === 1 ? "" : "s"} selected
              </p>
            )}
          </div>
        )}
      </div>

      <div className="space-y-3 rounded-lg border p-3">
        <label className="flex cursor-pointer items-start gap-2.5 text-sm font-medium">
          <Checkbox
            checked={specifyRequesters}
            onCheckedChange={(v) => {
              const next = v === true;
              setSpecifyRequesters(next);
              if (!next) {
                setRequesterIds(transferOwnership ? [] : [meId]);
                setRequesterSearch("");
              }
            }}
            className="mt-0.5"
          />
          <span>
            Requested by (self and/or other users)
            <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
              Everyone listed here can monitor this task&apos;s status, comments, and logged hours.
              Defaults to you unless transferring ownership.
            </span>
          </span>
        </label>
        {specifyRequesters && (
          <div>
            <label className="mb-2 flex cursor-pointer items-center gap-2 rounded-md border bg-muted/20 px-2 py-1.5 text-sm font-medium">
              <Checkbox
                checked={requesterIds.includes(meId)}
                onCheckedChange={() => toggleRequester(meId)}
              />
              <span>Self (you)</span>
            </label>
            {others.length > 0 && (
              <div className="relative mb-2">
                <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
                <Input
                  value={requesterSearch}
                  onChange={(e) => setRequesterSearch(e.target.value)}
                  placeholder="Search additional requesters…"
                  className="h-8 pl-8 text-xs"
                />
              </div>
            )}
            {filteredRequesters.length > 0 && (
              <div className="max-h-44 space-y-1.5 overflow-y-auto">
                {filteredRequesters.map((u) => (
                  <label
                    key={u.id}
                    className="flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 text-sm hover:bg-muted/40"
                  >
                    <Checkbox
                      checked={requesterIds.includes(u.id)}
                      onCheckedChange={() => toggleRequester(u.id)}
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {u.name}{" "}
                      <span className="text-xs text-muted-foreground">
                        (@{u.username} · {u.role})
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            {requesterIds.length > 0 && (
              <p className="mt-2 text-xs text-primary">
                {requesterIds.length} requester{requesterIds.length === 1 ? "" : "s"} selected
              </p>
            )}
          </div>
        )}
      </div>

      <div className="space-y-3 rounded-lg border p-3">
        <label className="flex cursor-pointer items-start gap-2.5 text-sm font-medium">
          <Checkbox
            checked={isEvent}
            onCheckedChange={(v) => {
              const next = v === true;
              setIsEvent(next);
              if (next) setExcludeFromWorkHours(true);
            }}
            className="mt-0.5"
          />
          <span>
            Mark as Event (no duration — e.g. Leave, Office Entry/Exit)
            <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
              Events are recorded as a date (and optional single clock time) with zero duration, excluded from work-hour totals, and displayed directly on the Effort Calendar.
            </span>
          </span>
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
          <Checkbox
            checked={isEvent || excludeFromWorkHours}
            disabled={isEvent}
            onCheckedChange={(v) => setExcludeFromWorkHours(v === true)}
          />
          Non-work / Break task (exclude from work hours — e.g. Lunch, Breakfast)
        </label>
        <p className="mt-1 text-xs text-muted-foreground">
          Entries still show on the daily calendar timeline, but are separated from productive work hour totals and can be filtered in Hours &amp; Reports.
        </p>
      </div>

      <div className="rounded-lg border p-3">
        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
          <Checkbox checked={reminder} onCheckedChange={(v) => setReminder(v === true)} />
          Remind participants at a specific time (optional)
        </label>
        {reminder ? (
          <div className="mt-3 max-w-[12rem] space-y-1.5">
            <Label htmlFor="reminder-time">Reminder time (IST)</Label>
            <Input
              id="reminder-time"
              type="time"
              value={reminderTime}
              onChange={(e) => setReminderTime(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              The reminder appears in each participant&apos;s notification bell at this time.
            </p>
          </div>
        ) : (
          <p className="mt-1 text-xs text-muted-foreground">
            No definite reminder time set.
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Create task
        </Button>
        <Button type="button" variant="ghost" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

"use client";

import { useState } from "react";
import Link from "next/link";
import { apiPath } from "sanapp-common-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { fmtIstDateTime } from "@/lib/labels";
import {
  DAY_TYPE_LABELS,
  LOCATION_LABELS,
  TIMING_LABELS,
  type DayTypeKey,
  type EffortBreakdown,
  type LocationKey,
  type TimingKey,
} from "@/lib/effort-breakdown";
import {
  ArrowLeft,
  Briefcase,
  CalendarDays,
  Clock,
  ExternalLink,
  Eye,
  Home,
  ListTodo,
  Loader2,
  MapPin,
  MessageSquare,
  Palmtree,
  Paperclip,
  Send,
  Sun,
  Ticket,
  Timer,
  User,
  UserCheck,
} from "lucide-react";

type SimpleUser = { id: string; username: string; name: string };

type EffortCommentItem = {
  id: string;
  body: string;
  createdAt: string;
  user: SimpleUser;
};

export type EffortDetailData = {
  id: string;
  source: "TASK" | "REQUEST";
  targetId: string;
  targetHref: string;
  title: string;
  subtitle: string;
  requestNumber?: number;
  status: string;
  worker: SimpleUser;
  date: string;
  startMin: number | null;
  endMin: number | null;
  actualMinutes: number;
  note: string | null;
  location: string | null;
  inCampus: boolean | null;
  onLeave: boolean;
  beyondHoursOffice: boolean;
  beyondHoursHome: boolean;
  onHoliday: boolean;
  effortBreakdown?: EffortBreakdown;
  excludeFromWorkHours?: boolean;
  requestedByUser: SimpleUser | null;
  viewers: SimpleUser[];
  attachments: { id: string; name: string; size: number }[];
  createdAt: string;
  comments: EffortCommentItem[];
};

function fmtMin(min: number): string {
  const clamped = Math.max(0, Math.min(1440, min));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function fmtDuration(mins: number): string {
  if (!mins) return "0m";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

export function EffortDetailClient({
  initialEffort,
}: {
  initialEffort: EffortDetailData;
}) {
  const [effort, setEffort] = useState<EffortDetailData>(initialEffort);
  const [commentText, setCommentText] = useState("");
  const [posting, setPosting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const isReq = effort.source === "REQUEST";
  const hasSlot = effort.startMin !== null && effort.endMin !== null;
  const slotSpan = hasSlot ? Math.max(0, effort.endMin! - effort.startMin!) : null;

  const conditions = [
    effort.onLeave ? { key: "leave", label: "On Leave", icon: Palmtree, cls: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200" } : null,
    effort.onHoliday ? { key: "holiday", label: "On Holiday", icon: Sun, cls: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-700 dark:bg-rose-950/50 dark:text-rose-200" } : null,
    effort.beyondHoursOffice ? { key: "office", label: "Beyond Work Hours (Office)", icon: Briefcase, cls: "border-purple-300 bg-purple-50 text-purple-800 dark:border-purple-700 dark:bg-purple-950/50 dark:text-purple-200" } : null,
    effort.beyondHoursHome ? { key: "home", label: "Beyond Work Hours (Home)", icon: Home, cls: "border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-200" } : null,
  ].filter((x): x is NonNullable<typeof x> => x !== null);

  async function postComment(e: React.FormEvent) {
    e.preventDefault();
    const text = commentText.trim();
    if (!text) return;
    setPosting(true);
    setErr(null);
    setOkMsg(null);
    try {
      const res = await fetch(
        apiPath(`/api/tasks/effort/${effort.id}?source=${effort.source}`),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ body: text }),
        }
      );
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(d?.error ?? "Could not post comment");
        return;
      }
      setEffort((prev) => ({
        ...prev,
        comments: [...prev.comments, d.comment],
      }));
      setCommentText("");
      setOkMsg("Comment posted and participants notified.");
      setTimeout(() => setOkMsg(null), 4000);
    } finally {
      setPosting(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <div className="rounded-lg border bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={isReq ? "secondary" : "default"}>
                {isReq ? (
                  <span className="inline-flex items-center gap-1">
                    <Ticket className="h-3 w-3" /> REQ-{effort.requestNumber}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <ListTodo className="h-3 w-3" /> Task Effort
                  </span>
                )}
              </Badge>
              <Badge variant="outline">{effort.status}</Badge>
              {effort.excludeFromWorkHours && (
                <Badge variant="secondary" className="border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                  Non-work / Break
                </Badge>
              )}
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <CalendarDays className="h-3.5 w-3.5" /> {effort.date}
              </span>
            </div>
            <h1 className="text-xl font-semibold tracking-tight">{effort.title}</h1>
            <p className="text-sm text-muted-foreground">{effort.subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={effort.targetHref}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-3 text-xs font-medium hover:bg-muted"
            >
              Open {isReq ? "Request" : "Task"}
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/tasks"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-3 text-xs font-medium hover:bg-muted"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Calendar
            </Link>
          </div>
        </div>

        {/* Distinct Duration vs Actual Effort Summary */}
        <div className="mt-5 grid gap-3 sm:grid-cols-4">
          <div className="rounded-md border bg-muted/20 p-3">
            <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              <Clock className="h-3.5 w-3.5" /> Duration (Time Slot)
            </p>
            <p className="mt-1 font-mono text-sm font-semibold">
              {hasSlot ? `${fmtMin(effort.startMin!)} – ${fmtMin(effort.endMin!)}` : "Unscheduled"}
            </p>
            {slotSpan !== null && (
              <p className="text-xs text-muted-foreground">Window: {fmtDuration(slotSpan)}</p>
            )}
          </div>

          <div className="rounded-md border border-primary/25 bg-primary/5 p-3">
            <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-primary">
              <Timer className="h-3.5 w-3.5" /> Actual Effort
            </p>
            <p className="mt-1 text-lg font-bold text-primary">
              {fmtDuration(effort.actualMinutes)}
            </p>
            <p className="text-xs text-muted-foreground">{effort.actualMinutes} minutes</p>
          </div>

          <div className="rounded-md border bg-muted/20 p-3">
            <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              <User className="h-3.5 w-3.5" /> Logged By
            </p>
            <p className="mt-1 text-sm font-semibold">{effort.worker.name}</p>
            <p className="text-xs text-muted-foreground">{effort.worker.username}</p>
          </div>

          <div className="rounded-md border bg-muted/20 p-3">
            <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              <UserCheck className="h-3.5 w-3.5" /> Requested By
            </p>
            <p className="mt-1 text-sm font-semibold">
              {effort.requestedByUser ? effort.requestedByUser.name : "—"}
            </p>
            {effort.requestedByUser && (
              <p className="text-xs text-muted-foreground">{effort.requestedByUser.username}</p>
            )}
          </div>
        </div>

        {/* Metadata Row */}
        <div className="mt-4 flex flex-wrap items-center gap-4 border-t pt-4 text-xs">
          {effort.viewers.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 font-medium text-muted-foreground">
                <Eye className="h-3.5 w-3.5" /> Viewers:
              </span>
              {effort.viewers.map((v) => (
                <Badge key={v.id} variant="outline" className="text-[11px] font-normal">
                  {v.name} ({v.username})
                </Badge>
              ))}
            </div>
          )}

          {isReq && effort.location && (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <MapPin className="h-3.5 w-3.5" />
              {effort.location} ({effort.inCampus ? "In campus" : "Off campus"})
            </span>
          )}

          {effort.effortBreakdown && (
            <div className="flex flex-wrap items-center gap-1.5">
              {(Object.entries(effort.effortBreakdown.dayType).filter(([, v]) => (v ?? 0) > 0) as [DayTypeKey, number][]).map(([k, v]) => (
                <Badge key={`dt-${k}`} variant="outline" className="text-[11px] font-normal">
                  {DAY_TYPE_LABELS[k]}: {fmtDuration(v)}
                </Badge>
              ))}
              {(Object.entries(effort.effortBreakdown.location).filter(([, v]) => (v ?? 0) > 0) as [LocationKey, number][]).map(([k, v]) => (
                <Badge key={`loc-${k}`} variant="secondary" className="text-[11px] font-normal">
                  {LOCATION_LABELS[k]}: {fmtDuration(v)}
                </Badge>
              ))}
              {(Object.entries(effort.effortBreakdown.timing).filter(([, v]) => (v ?? 0) > 0) as [TimingKey, number][]).map(([k, v]) => (
                <Badge key={`tm-${k}`} variant="outline" className="border-primary/30 text-[11px] font-normal text-primary">
                  {TIMING_LABELS[k]}: {fmtDuration(v)}
                </Badge>
              ))}
            </div>
          )}

          {conditions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {conditions.map((c) => {
                const Icon = c.icon;
                return (
                  <span
                    key={c.key}
                    className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${c.cls}`}
                  >
                    <Icon className="h-3 w-3" /> {c.label}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {/* Work Note */}
        <div className="mt-4 rounded-md border bg-muted/20 p-3.5">
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Work Description
          </p>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">
            {effort.note || "No description provided."}
          </p>
        </div>

        {/* Attachments */}
        {effort.attachments.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {effort.attachments.map((att) => (
              <a
                key={att.id}
                href={apiPath(`/api/tasks/${effort.targetId}/attachments/${att.id}`)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
              >
                <Paperclip className="h-3.5 w-3.5 text-muted-foreground" />
                {att.name} ({Math.max(1, Math.round(att.size / 1024))} KB)
              </a>
            ))}
          </div>
        )}
      </div>

      {/* Viewer Comments & Responses */}
      <div className="rounded-lg border bg-card">
        <div className="flex items-center justify-between border-b px-5 py-3.5">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold">
              Viewer Comments &amp; Responses ({effort.comments.length})
            </h2>
          </div>
          <span className="text-xs text-muted-foreground">
            Posting notifies the worker and viewers via App &amp; Email
          </span>
        </div>

        <div className="divide-y">
          {effort.comments.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              No comments yet. Ask a question or share feedback below.
            </div>
          ) : (
            effort.comments.map((c) => (
              <div key={c.id} className="px-5 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold">
                    {c.user.name}{" "}
                    <span className="text-xs font-normal text-muted-foreground">
                      ({c.user.username})
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {fmtIstDateTime(c.createdAt)}
                  </span>
                </div>
                <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
                  {c.body}
                </p>
              </div>
            ))
          )}
        </div>

        <form onSubmit={postComment} className="border-t bg-muted/15 p-4">
          <Textarea
            rows={3}
            placeholder="Write a comment, ask for clarification, or respond to this effort..."
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            className="bg-background"
          />
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs">
              {err && <span className="font-medium text-destructive">{err}</span>}
              {okMsg && <span className="font-medium text-emerald-600 dark:text-emerald-400">{okMsg}</span>}
            </div>
            <Button type="submit" size="sm" disabled={posting || !commentText.trim()}>
              {posting ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <Send className="mr-1.5 h-4 w-4" />
              )}
              Post Comment
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

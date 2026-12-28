"use client";

import { useCallback, useEffect, useState } from "react";
import { apiPath } from "sanapp-common-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { PaginationBar } from "./PaginationBar";
import {
  ArrowRight,
  Clock,
  FileText,
  History,
  ListTodo,
  Loader2,
  MessageSquare,
  Package,
  RefreshCw,
  Search,
  Ticket,
} from "lucide-react";

type ActivityCategory = "TASK" | "EFFORT" | "COMMENT" | "REQUEST";

type ActivityItem = {
  id: string;
  category: ActivityCategory;
  action: string;
  actionLabel: string;
  title: string;
  message: string;
  minutes?: number | null;
  assetTag?: string | null;
  assetName?: string | null;
  href: string;
  secondaryHref?: string | null;
  secondaryLabel?: string | null;
  createdAt: string;
};

type ActivityResp = {
  items: ActivityItem[];
  counts: {
    all: number;
    TASK: number;
    EFFORT: number;
    COMMENT: number;
    REQUEST: number;
  };
  user: { id: string; name: string; username: string };
};

type UserOption = { id: string; name: string; username: string; role: string };

function fmtMin(m: number) {
  if (!m) return "0m";
  const h = Math.floor(m / 60);
  const min = m % 60;
  if (h && min) return `${h}h ${min}m`;
  if (h) return `${h}h`;
  return `${min}m`;
}

function fmtRelative(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return "yesterday";
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

function fmtIST(iso: string): string {
  return (
    new Date(iso).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Kolkata",
    }) + " IST"
  );
}

function categoryMeta(item: ActivityItem) {
  if (item.category === "TASK") {
    return {
      icon: ListTodo,
      badgeCls:
        "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200",
      linkLabel: "Open Task",
    };
  }
  if (item.category === "EFFORT") {
    return {
      icon: Clock,
      badgeCls:
        "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200",
      linkLabel: item.href.includes("/requests/") ? "Open Request" : "Open Effort",
    };
  }
  if (item.category === "COMMENT") {
    return {
      icon: MessageSquare,
      badgeCls:
        "border-purple-200 bg-purple-50 text-purple-800 dark:border-purple-800 dark:bg-purple-950/50 dark:text-purple-200",
      linkLabel: item.href.includes("/requests/") ? "Open Request" : "Open Effort",
    };
  }
  return {
    icon: Ticket,
    badgeCls:
      "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200",
    linkLabel: "Open Request",
  };
}

export function RecentActivityClient({
  meId,
  canViewOthers = false,
  users = [],
}: {
  meId: string;
  canViewOthers?: boolean;
  users?: UserOption[];
}) {
  const [userId, setUserId] = useState(meId);
  const [category, setCategory] = useState<string>("");
  const [search, setSearch] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [data, setData] = useState<ActivityResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQ(search.trim());
      setPage(1);
    }, 220);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const qs = new URLSearchParams();
      if (userId) qs.set("userId", userId);
      if (category) qs.set("category", category);
      if (debouncedQ) qs.set("q", debouncedQ);
      const res = await fetch(apiPath(`/api/activity?${qs}`), { cache: "no-store" });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setErr(d?.error ?? "Could not load recent activity.");
        setData(null);
        return;
      }
      setData(await res.json());
    } catch {
      setErr("Network error — please try again.");
    } finally {
      setLoading(false);
    }
  }, [userId, category, debouncedQ]);

  useEffect(() => {
    load();
  }, [load]);

  const items = data?.items ?? [];
  const counts = data?.counts ?? { all: 0, TASK: 0, EFFORT: 0, COMMENT: 0, REQUEST: 0 };
  const paged = items.slice((page - 1) * pageSize, page * pageSize);

  const tabs: { value: string; label: string; count: number }[] = [
    { value: "", label: "All", count: counts.all },
    { value: "TASK", label: "Tasks", count: counts.TASK },
    { value: "EFFORT", label: "Effort Logs", count: counts.EFFORT },
    { value: "COMMENT", label: "Comments", count: counts.COMMENT },
    { value: "REQUEST", label: "Requests", count: counts.REQUEST },
  ];

  return (
    <div className="space-y-4">
      {/* Filter Toolbar */}
      <div className="space-y-3 rounded-lg border bg-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {tabs.map((t) => {
              const active = category === t.value;
              return (
                <button
                  key={t.label}
                  type="button"
                  onClick={() => {
                    setCategory(t.value);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  }`}
                >
                  <span>{t.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0 text-[10px] ${
                      active ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {t.count}
                  </span>
                </button>
              );
            })}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={load}
            disabled={loading}
          >
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks, requests, assets, comments…"
              className="h-9 pl-8 text-sm"
            />
          </div>

          {canViewOthers && users.length > 0 && (
            <div className="w-56">
              <SearchableSelect
                aria-label="Filter by user"
                value={userId}
                onValueChange={(v) => {
                  setUserId(v);
                  setPage(1);
                }}
                options={users.map((u) => ({
                  value: u.id,
                  label: u.id === meId ? `${u.name} (You)` : `${u.name} (@${u.username})`,
                }))}
                placeholder="Select user..."
                searchPlaceholder="Search user..."
                className="h-9 text-sm"
              />
            </div>
          )}
        </div>
      </div>

      {err && (
        <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
          {err}
        </div>
      )}

      {/* Activity Feed */}
      <div className="rounded-lg border bg-card">
        <div className="flex items-center justify-between border-b px-4 py-2.5">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <History className="h-4 w-4 text-primary" />
            {data?.user ? `${data.user.name}'s Recent Activity` : "Activity History"}
          </div>
          <span className="text-xs text-muted-foreground">
            Recent first · {items.length} entr{items.length === 1 ? "y" : "ies"}
          </span>
        </div>

        {loading && !data ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading recent activity…
          </div>
        ) : paged.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-sm text-muted-foreground">
            <FileText className="h-8 w-8 opacity-40" />
            <p>No activity found for the current filter.</p>
          </div>
        ) : (
          <>
            <div className="divide-y">
              {paged.map((item) => {
                const meta = categoryMeta(item);
                const Icon = meta.icon;
                return (
                  <div
                    key={item.id}
                    className="flex flex-col gap-2.5 p-4 transition-colors hover:bg-muted/25 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border bg-muted/40">
                        <Icon className="h-4 w-4 text-muted-foreground" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className={`text-[10px] font-semibold ${meta.badgeCls}`}>
                            {item.actionLabel}
                          </Badge>
                          {typeof item.minutes === "number" && (
                            <Badge variant="secondary" className="text-[10px]">
                              {fmtMin(item.minutes)}
                            </Badge>
                          )}
                          {item.assetTag && (
                            <Badge variant="outline" className="gap-1 text-[10px]">
                              <Package className="h-3 w-3" />
                              Asset: {item.assetTag}
                              {item.assetName ? ` — ${item.assetName}` : ""}
                            </Badge>
                          )}
                          <span className="text-[11px] text-muted-foreground" title={fmtIST(item.createdAt)}>
                            {fmtRelative(item.createdAt)} · {fmtIST(item.createdAt)}
                          </span>
                        </div>

                        <p className="truncate text-sm font-semibold text-foreground">{item.title}</p>
                        <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">
                          {item.message}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5 pl-11 sm:pl-0">
                      {item.secondaryHref && item.secondaryLabel && (
                        <a
                          href={apiPath(item.secondaryHref)}
                          className="inline-flex h-8 items-center rounded-md border bg-background px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                        >
                          {item.secondaryLabel}
                        </a>
                      )}
                      <a
                        href={apiPath(item.href)}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-primary/30 bg-primary/5 px-2.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/10"
                      >
                        {meta.linkLabel}
                        <ArrowRight className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
            <PaginationBar
              total={items.length}
              page={page}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              pageSizeOptions={[10, 25, 50]}
            />
          </>
        )}
      </div>
    </div>
  );
}

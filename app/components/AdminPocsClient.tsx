"use client";

import { useMemo, useState } from "react";
import { PRIMARY_ROLE_LABELS } from "@/lib/labels";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { PaginationBar } from "./PaginationBar";

export type PocDirectoryEntry = {
  userId: string;
  name: string;
  username: string;
  email: string | null;
  primaryRole: string | null;
  openCount: number;
  assignments: {
    id: string;
    categoryId: string;
    categoryName: string;
    subCategoryName: string | null;
    queueOrder: number;
  }[];
};

export function AdminPocsClient({
  pocs,
  categories,
}: {
  pocs: PocDirectoryEntry[];
  categories: { id: string; name: string }[];
}) {
  const [q, setQ] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return pocs.filter((p) => {
      if (categoryId && !p.assignments.some((a) => a.categoryId === categoryId)) return false;
      if (!query) return true;
      const hay = [
        p.name,
        p.username,
        p.email ?? "",
        ...p.assignments.map((a) => `${a.categoryName} ${a.subCategoryName ?? ""}`),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(query);
    });
  }, [pocs, q, categoryId]);

  const rows = filtered.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
        <div className="min-w-[220px] flex-1">
          <label htmlFor="pocSearch" className="mb-1.5 block text-xs font-medium text-muted-foreground">
            Search POC or Category
          </label>
          <Input
            id="pocSearch"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Name, username, email, category..."
          />
        </div>
        <div className="min-w-[220px] sm:w-64">
          <label htmlFor="pocCat" className="mb-1.5 block text-xs font-medium text-muted-foreground">
            Filter by category
          </label>
          <SearchableSelect
            id="pocCat"
            value={categoryId}
            onValueChange={(v) => {
              setCategoryId(v);
              setPage(1);
            }}
            clearable
            options={categories.map((c) => ({ value: c.id, label: c.name }))}
            placeholder="All categories"
            searchPlaceholder="Search categories..."
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                <th className="p-3">POC</th>
                <th className="p-3">Primary role</th>
                <th className="p-3">Email</th>
                <th className="p-3">Assigned Categories &amp; Sub-categories</th>
                <th className="p-3 text-right">Open assigned</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.userId} className="border-b last:border-0 align-top">
                  <td className="p-3">
                    <div className="font-medium">{p.name}</div>
                    <div className="text-xs text-muted-foreground">@{p.username}</div>
                  </td>
                  <td className="p-3 text-muted-foreground">
                    {p.primaryRole ? PRIMARY_ROLE_LABELS[p.primaryRole] ?? p.primaryRole : "—"}
                  </td>
                  <td className="p-3 text-muted-foreground">{p.email ?? "—"}</td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-1.5">
                      {p.assignments.map((a) => (
                        <span
                          key={a.id}
                          className="inline-flex items-center gap-1 rounded-md border bg-slate-50 px-2 py-0.5 text-xs text-slate-800"
                        >
                          <span className="font-medium">{a.categoryName}</span>
                          {a.subCategoryName && (
                            <span className="text-slate-500">/ {a.subCategoryName}</span>
                          )}
                          <span className="text-[10px] text-slate-400">#{a.queueOrder}</span>
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="p-3 text-right font-medium tabular-nums">{p.openCount}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-muted-foreground">
                    No active POC assignments match your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <PaginationBar
          total={filtered.length}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          pageSizeOptions={[10, 15, 25, 50]}
        />
      </div>
    </div>
  );
}

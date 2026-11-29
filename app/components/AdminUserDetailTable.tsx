"use client";

import { useState } from "react";
import { apiPath } from "sanapp-common-ui";
import { fmtIstDateTime, fmtRequestNumber, statusLabel } from "@/lib/labels";
import { PaginationBar } from "./PaginationBar";

export type UserDetailReqRow = {
  id: string;
  number: number;
  title: string;
  status: string;
  createdAtIso: string;
  resolvedAtIso: string | null;
  categoryName: string;
  onBehalfName: string | null;
};

export function AdminUserDetailTable({ rows }: { rows: UserDetailReqRow[] }) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const paged = rows.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="mt-3 overflow-hidden rounded-lg border bg-card">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs uppercase text-muted-foreground">
              <th className="p-3">#</th>
              <th className="p-3">Raised at (IST)</th>
              <th className="p-3">Title</th>
              <th className="p-3">Category</th>
              <th className="p-3">On behalf of</th>
              <th className="p-3">Status</th>
              <th className="p-3">Resolved at (IST)</th>
            </tr>
          </thead>
          <tbody>
            {paged.map((r) => (
              <tr key={r.id} className="border-b last:border-0 align-top">
                <td className="p-3 font-semibold">{fmtRequestNumber(r.number)}</td>
                <td className="p-3 whitespace-nowrap">{fmtIstDateTime(r.createdAtIso)}</td>
                <td className="p-3">
                  <a href={apiPath(`/requests/${r.id}`)} className="text-primary hover:underline">
                    {r.title}
                  </a>
                </td>
                <td className="p-3">{r.categoryName}</td>
                <td className="p-3">{r.onBehalfName ?? "—"}</td>
                <td className="p-3">{statusLabel(r.status)}</td>
                <td className="p-3 whitespace-nowrap">
                  {r.resolvedAtIso ? fmtIstDateTime(r.resolvedAtIso) : "—"}
                </td>
              </tr>
            ))}
            {paged.length === 0 && (
              <tr>
                <td colSpan={7} className="p-4 text-center text-muted-foreground">
                  No requests in this range.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <PaginationBar
        total={rows.length}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        pageSizeOptions={[10, 15, 25, 50]}
      />
    </div>
  );
}

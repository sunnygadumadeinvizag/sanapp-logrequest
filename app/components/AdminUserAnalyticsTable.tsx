"use client";

import { useState } from "react";
import { apiPath } from "sanapp-common-ui";
import { fmtMinutes } from "@/lib/labels";
import { Card, CardContent } from "@/components/ui/card";
import { PaginationBar } from "./PaginationBar";

export type UserAnalyticsRow = {
  id: string;
  username: string;
  name: string;
  primaryRole: string | null;
  raised: number;
  raisedFor: number;
  assigned: number;
  solved: number;
  workMinutes: number;
};

export function AdminUserAnalyticsTable({
  rows,
  exportQuery,
}: {
  rows: UserAnalyticsRow[];
  exportQuery: string;
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const paged = rows.slice((page - 1) * pageSize, page * pageSize);

  return (
    <Card>
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs uppercase text-muted-foreground">
              <th className="p-3">User</th>
              <th className="p-3">Primary role</th>
              <th className="p-3 text-right">Raised</th>
              <th className="p-3 text-right">On behalf</th>
              <th className="p-3 text-right">Assigned</th>
              <th className="p-3 text-right">Solved (closed)</th>
              <th className="p-3 text-right">Work time</th>
            </tr>
          </thead>
          <tbody>
            {paged.map((r) => (
              <tr key={r.id} className="border-b last:border-0 hover:bg-muted/40">
                <td className="p-3 font-medium">
                  <a
                    href={apiPath(`/admin/analytics/users/${r.id}${exportQuery ? `?${exportQuery}` : ""}`)}
                    className="text-primary hover:underline"
                  >
                    {r.name}
                  </a>{" "}
                  <span className="text-xs text-muted-foreground">({r.username})</span>
                </td>
                <td className="p-3 text-muted-foreground">
                  {r.primaryRole?.replace(/_/g, " ").toLowerCase() ?? "—"}
                </td>
                <td className="p-3 text-right">{r.raised}</td>
                <td className="p-3 text-right">{r.raisedFor}</td>
                <td className="p-3 text-right">{r.assigned}</td>
                <td className="p-3 text-right">{r.solved}</td>
                <td className="p-3 text-right font-medium">{fmtMinutes(r.workMinutes)}</td>
              </tr>
            ))}
            {paged.length === 0 && (
              <tr>
                <td colSpan={7} className="p-6 text-center text-muted-foreground">
                  No users found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </CardContent>
      <PaginationBar
        total={rows.length}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        pageSizeOptions={[10, 15, 25, 50]}
      />
    </Card>
  );
}

"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PaginationBar } from "./PaginationBar";

export type CategoryAnalyticsItem = {
  name: string;
  raised: number;
  solved: number;
  resolved: number;
  inFlight: number;
  subs: {
    name: string;
    raised: number;
    solved: number;
    resolved: number;
    inFlight: number;
  }[];
};

export function AdminCategoryAnalyticsClient({ catRows }: { catRows: CategoryAnalyticsItem[] }) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const paged = catRows.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="mt-4 space-y-3">
      {paged.map((c) => (
        <Card key={c.name}>
          <CardHeader className="pb-2">
            <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>{c.name}</span>
              <span className="text-xs font-normal text-muted-foreground">
                raised {c.raised} · solved {c.solved} · resolved {c.resolved} · in flight {c.inFlight}
              </span>
            </CardTitle>
          </CardHeader>
          {c.subs.length > 0 && (
            <CardContent className="overflow-x-auto p-0">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                    <th className="p-2 pl-4">Sub-category</th>
                    <th className="p-2 text-right">Raised</th>
                    <th className="p-2 text-right">Solved</th>
                    <th className="p-2 text-right">Resolved</th>
                    <th className="p-2 pr-4 text-right">In flight</th>
                  </tr>
                </thead>
                <tbody>
                  {c.subs.map((s) => (
                    <tr key={s.name} className="border-b last:border-0">
                      <td className="p-2 pl-4 font-medium">{s.name}</td>
                      <td className="p-2 text-right">{s.raised}</td>
                      <td className="p-2 text-right">{s.solved}</td>
                      <td className="p-2 text-right">{s.resolved}</td>
                      <td className="p-2 pr-4 text-right">{s.inFlight}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          )}
        </Card>
      ))}
      <div className="rounded-lg border bg-card">
        <PaginationBar
          total={catRows.length}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          pageSizeOptions={[10, 25, 50]}
        />
      </div>
    </div>
  );
}

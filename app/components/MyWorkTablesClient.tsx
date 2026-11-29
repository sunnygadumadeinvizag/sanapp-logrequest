"use client";

import { useState } from "react";
import { apiPath } from "sanapp-common-ui";
import { fmtMinutes, fmtIstDateTime, fmtRequestNumber } from "@/lib/labels";
import { Badge } from "@/components/ui/badge";
import { PaginationBar } from "./PaginationBar";

export type MyWorkReqRow = {
  reqId: string;
  number: number;
  title: string;
  minutes: number;
  sessions: number;
};

export type MyWorkSessionRow = {
  id: string;
  requestId: string;
  number: number;
  title: string;
  note: string | null;
  startedAtIso: string;
  minutes: number;
};

export function MyWorkTablesClient({
  perRequest,
  sessions,
}: {
  perRequest: MyWorkReqRow[];
  sessions: MyWorkSessionRow[];
}) {
  const [reqPage, setReqPage] = useState(1);
  const [reqPageSize, setReqPageSize] = useState(10);
  const [sesPage, setSesPage] = useState(1);
  const [sesPageSize, setSesPageSize] = useState(15);

  const pagedReqs = perRequest.slice((reqPage - 1) * reqPageSize, reqPage * reqPageSize);
  const pagedSessions = sessions.slice((sesPage - 1) * sesPageSize, sesPage * sesPageSize);

  return (
    <>
      <div className="mt-6 rounded-lg border bg-card">
        <div className="border-b px-4 py-3">
          <h3 className="text-sm font-semibold">Time by request ({perRequest.length})</h3>
        </div>
        <div className="divide-y">
          {perRequest.length === 0 && (
            <p className="p-6 text-sm text-muted-foreground">No work logged yet.</p>
          )}
          {pagedReqs.map((v) => (
            <a
              key={v.reqId}
              href={apiPath(`/requests/${v.reqId}`)}
              className="group flex items-center justify-between p-3 no-underline transition-colors hover:bg-muted/40 hover:no-underline"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  {fmtRequestNumber(v.number)} — {v.title}
                </p>
                <p className="text-xs text-muted-foreground">
                  {v.sessions} session{v.sessions === 1 ? "" : "s"}
                </p>
              </div>
              <span className="text-sm font-semibold">{fmtMinutes(v.minutes)}</span>
            </a>
          ))}
        </div>
        {perRequest.length > 0 && (
          <PaginationBar
            total={perRequest.length}
            page={reqPage}
            pageSize={reqPageSize}
            onPageChange={setReqPage}
            onPageSizeChange={setReqPageSize}
            pageSizeOptions={[10, 25, 50]}
          />
        )}
      </div>

      <div className="mt-4 rounded-lg border bg-card">
        <div className="border-b px-4 py-3">
          <h3 className="text-sm font-semibold">Work sessions ({sessions.length})</h3>
        </div>
        <div className="divide-y">
          {sessions.length === 0 && (
            <p className="p-6 text-sm text-muted-foreground">No work sessions yet.</p>
          )}
          {pagedSessions.map((w) => (
            <div
              key={w.id}
              className="group flex items-center justify-between gap-3 p-3 text-sm transition-colors hover:bg-muted/40"
            >
              <a
                href={apiPath(`/requests/${w.requestId}`)}
                className="min-w-0 cursor-pointer truncate no-underline hover:no-underline"
              >
                <span className="font-medium">{fmtRequestNumber(w.number)}</span> — {w.title}
                {w.note && <span className="text-muted-foreground"> · {w.note}</span>}
              </a>
              <div className="flex shrink-0 items-center gap-3">
                <span className="text-xs text-muted-foreground">
                  {w.startedAtIso ? fmtIstDateTime(w.startedAtIso) : ""}
                </span>
                <Badge variant="outline">{fmtMinutes(w.minutes)}</Badge>
              </div>
            </div>
          ))}
        </div>
        {sessions.length > 0 && (
          <PaginationBar
            total={sessions.length}
            page={sesPage}
            pageSize={sesPageSize}
            onPageChange={setSesPage}
            onPageSizeChange={setSesPageSize}
            pageSizeOptions={[10, 15, 25, 50]}
          />
        )}
      </div>
    </>
  );
}

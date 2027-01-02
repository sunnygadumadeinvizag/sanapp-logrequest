import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { sessionUser } from "@/lib/requests";
import {
  loadPersonHours,
  loadTeamHours,
  resolveHoursViewAccess,
  type HoursFilters,
} from "@/lib/hours";
import { formatSegmentLabel } from "@/lib/effort-breakdown";

export const dynamic = "force-dynamic";

function fmtSlot(startMin?: number | null, endMin?: number | null): string {
  if (startMin === null || startMin === undefined || endMin === null || endMin === undefined) return "—";
  const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return `${fmt(startMin)}–${fmt(endMin)}`;
}

function parseFilters(url: URL): HoursFilters {
  const excludeNonWork =
    url.searchParams.get("excludeNonWork") !== "0" &&
    url.searchParams.get("excludeNonWork") !== "false";
  const rawIncludeIds = url.searchParams.get("includeTaskIds") ?? "";
  const includeTaskIds = rawIncludeIds
    ? rawIncludeIds.split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  const rawExcludeIds = url.searchParams.get("excludeTaskIds") ?? "";
  const excludeTaskIds = rawExcludeIds
    ? rawExcludeIds.split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  const dayType = url.searchParams.get("dayType") || null;
  const location = url.searchParams.get("location") || null;
  const timing = url.searchParams.get("timing") || null;
  const rawAddedBy = url.searchParams.get("addedBy");
  const addedBy: HoursFilters["addedBy"] =
    rawAddedBy === "SELF" || rawAddedBy === "VIEWER" ? rawAddedBy : "ALL";
  const rawTaskSource = url.searchParams.get("taskSource");
  const taskSource: HoursFilters["taskSource"] =
    rawTaskSource === "OWN" || rawTaskSource === "TRANSFERRED" ? rawTaskSource : "ALL";
  const rawEntryKind = url.searchParams.get("entryKind");
  const entryKind: HoursFilters["entryKind"] =
    rawEntryKind === "WORK" || rawEntryKind === "EVENTS" ? rawEntryKind : "ALL";
  return {
    excludeNonWork,
    includeTaskIds,
    excludeTaskIds,
    dayType,
    location,
    timing,
    addedBy,
    taskSource,
    entryKind,
  };
}

/**
 * GET /api/hours/export?userId=&from=&to=&team=1&excludeNonWork=1&excludeTaskIds=&dayType=&location=&timing=
 * Downloads a filtered Excel (.xlsx) report of work hours and 3-level breakdown.
 */
export async function GET(request: NextRequest) {
  const me = await sessionUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const url = new URL(request.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const userId = url.searchParams.get("userId");
  const team = url.searchParams.get("team") === "1";
  const filters = parseFilters(url);

  const wb = XLSX.utils.book_new();

  if (team) {
    if (me.role !== "POC" && me.role !== "ADMIN") {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }
    const data = await loadTeamHours({ from, to, filters });
    const summaryRows = [
      ["Team Hours Report"],
      ["From", data.from, "To", data.to],
      ["Exclude Non-work/Break Tasks", filters.excludeNonWork ? "Yes" : "No"],
      [],
      [
        "Name",
        "Username",
        "Role",
        "Work Total (min)",
        "Request Work (min)",
        "Task Work (min)",
        "Non-work / Break (min)",
        "Working Day (min)",
        "On Leave (min)",
        "On Holiday (min)",
        "From Office (min)",
        "From Home (min)",
        "Away (min)",
        "Office Hours 09:00–18:00 (min)",
        "Beyond Office Hours (min)",
        "Active Days",
      ],
      ...data.people.map((p) => [
        p.name,
        p.username,
        p.role,
        p.totalMinutes,
        p.requestMinutes,
        p.taskMinutes,
        p.nonWorkMinutes,
        p.breakdown.workingDay,
        p.breakdown.onLeave,
        p.breakdown.onHoliday,
        p.breakdown.office,
        p.breakdown.home,
        p.breakdown.away,
        p.breakdown.officeHours,
        p.breakdown.beyondHours,
        p.activeDays,
      ]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), "Team Summary");

    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="team-hours-${data.from}-to-${data.to}.xlsx"`,
      },
    });
  }

  const targetId = userId || me.id;
  const access = await resolveHoursViewAccess(me, targetId);
  if (!access.allowed) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const data = await loadPersonHours({
    userId: targetId,
    from,
    to,
    limitEntries: 2000,
    filters: { ...filters, allowedTaskIds: access.allowedTaskIds },
  });

  const summaryRows = [
    ["Work Hours Report"],
    ["User", `${data.name} (${data.username})`],
    ["From", data.from, "To", data.to],
    ["Exclude Non-work/Break Tasks", filters.excludeNonWork ? "Yes" : "No"],
    [],
    ["Metric", "Minutes", "Formatted"],
    ["Work Effort Total", data.totalMinutes, data.totalMinutesLabel],
    ["Request Work", data.requestMinutes, data.requestMinutesLabel],
    ["Task Work", data.taskMinutes, data.taskMinutesLabel],
    ["Non-work / Break (excluded when filter ON)", data.nonWorkMinutes, data.nonWorkMinutesLabel],
    [],
    ["3-Level Breakdown", "Minutes"],
    ["Day Type — Working Day", data.breakdown.workingDay],
    ["Day Type — On Leave", data.breakdown.onLeave],
    ["Day Type — On Holiday", data.breakdown.onHoliday],
    ["Location — From Office", data.breakdown.office],
    ["Location — From Home", data.breakdown.home],
    ["Location — Away from Office & Home", data.breakdown.away],
    ["Timing — During Office Hours (09:00–18:00)", data.breakdown.officeHours],
    ["Timing — Beyond Office Hours", data.breakdown.beyondHours],
  ];

  const byMainTaskRows: (string | number)[][] = [
    ["Main Task", "Sub-task", "Minutes", "Formatted Time", "Logs"],
  ];
  for (const m of data.byMainTask) {
    const fmtM = (mins: number) => {
      const h = Math.floor(mins / 60);
      const min = mins % 60;
      if (h && min) return `${h}h ${min}m`;
      if (h) return `${h}h`;
      return `${min}m`;
    };
    byMainTaskRows.push([m.title, "(Total Umbrella)", m.totalMinutes, fmtM(m.totalMinutes), m.logs]);
    if (m.directMinutes > 0 && m.subTasks.length > 0) {
      byMainTaskRows.push([m.title, "(Direct)", m.directMinutes, fmtM(m.directMinutes), ""]);
    }
    for (const st of m.subTasks) {
      byMainTaskRows.push([m.title, st.title, st.minutes, fmtM(st.minutes), st.logs]);
    }
  }

  const detailRows = [
    [
      "Date (IST)",
      "Source",
      "Main Task",
      "Task / Request",
      "Duration Slot (IST)",
      "Actual Effort (min)",
      "Non-work / Break",
      "Working Day (min)",
      "On Leave (min)",
      "On Holiday (min)",
      "From Office (min)",
      "From Home (min)",
      "Away (min)",
      "Office Hours (min)",
      "Beyond Hours (min)",
      "Splits (Day · Location · Timing)",
      "Note",
    ],
    ...data.entries.map((e) => {
      const b = e.effortBreakdown;
      const splitsText = b?.segments?.length
        ? b.segments.map((s) => formatSegmentLabel(s, true)).join("; ")
        : "";
      return [
        e.date,
        e.source === "REQUEST" ? `REQ-${e.number ?? ""}` : "TASK",
        e.source === "TASK" ? (e.parentTaskTitle ?? e.title) : "",
        e.title,
        fmtSlot(e.startMin, e.endMin),
        e.minutes,
        e.excludeFromWorkHours ? "Yes" : "No",
        b?.dayType.workingDay ?? 0,
        b?.dayType.onLeave ?? 0,
        b?.dayType.onHoliday ?? 0,
        b?.location.office ?? 0,
        b?.location.home ?? 0,
        b?.location.away ?? 0,
        b?.timing.officeHours ?? 0,
        b?.timing.beyondHours ?? 0,
        splitsText,
        e.note ?? "",
      ];
    }),
  ];

  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), "Summary");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(byMainTaskRows), "By Main & Sub-task");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(detailRows), "Detailed Entries");

  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  return new NextResponse(buf, {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="hours-${data.username}-${data.from}-to-${data.to}.xlsx"`,
    },
  });
}

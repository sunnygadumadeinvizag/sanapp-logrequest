import { NextRequest, NextResponse } from "next/server";
import { sessionUser } from "@/lib/requests";
import {
  loadPersonHours,
  loadTeamHours,
  resolveHoursViewAccess,
  type HoursFilters,
} from "@/lib/hours";

export const dynamic = "force-dynamic";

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
 * GET /api/hours?userId=&from=YYYY-MM-DD&to=YYYY-MM-DD&team=1&excludeNonWork=1&includeTaskIds=&excludeTaskIds=&dayType=&location=&timing=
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

  if (team) {
    if (me.role !== "POC" && me.role !== "ADMIN") {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }
    const data = await loadTeamHours({ from, to, filters });
    return NextResponse.json(data);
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
    limitEntries: 500,
    filters: { ...filters, allowedTaskIds: access.allowedTaskIds },
  });
  return NextResponse.json({
    ...data,
    canViewOthers: me.role === "POC" || me.role === "ADMIN" || access.allowedTaskIds !== null,
  });
}

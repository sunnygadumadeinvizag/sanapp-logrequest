import { NextRequest, NextResponse } from "next/server";
import { sessionUser } from "@/lib/requests";
import { loadHoursCalendar, resolveHoursViewAccess, type HoursFilters } from "@/lib/hours";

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
 * GET /api/hours/calendar?month=YYYY-MM&userId=&excludeNonWork=1&includeTaskIds=&excludeTaskIds=&dayType=&location=&timing=
 * Month grid of a person's request + task hours (IST), accessible to self, viewers, POC & ADMIN.
 */
export async function GET(request: NextRequest) {
  const me = await sessionUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const url = new URL(request.url);
  const month =
    url.searchParams.get("month") ||
    new Date(Date.now() + (5 * 60 + 30) * 60000).toISOString().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: "bad_month" }, { status: 400 });
  }
  const userId = url.searchParams.get("userId") || me.id;
  const access = await resolveHoursViewAccess(me, userId);
  if (!access.allowed) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const filters = parseFilters(url);
  const data = await loadHoursCalendar({
    userId,
    month,
    filters: { ...filters, allowedTaskIds: access.allowedTaskIds },
  });
  return NextResponse.json(data);
}

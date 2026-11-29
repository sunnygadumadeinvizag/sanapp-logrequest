import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sessionUser, serializeRequest } from "@/lib/requests";
import { getSupervisedUserIds } from "@/lib/supervision";

export const dynamic = "force-dynamic";

// GET /api/supervision/work?personId=&status=&q=&page=&limit=
// Paginated list of requests involving people this user supervises.
export async function GET(request: NextRequest) {
  const me = await sessionUser();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const supervisedIds = await getSupervisedUserIds(me);
  const sp = request.nextUrl.searchParams;
  const page = Math.max(1, Number(sp.get("page") ?? "1") || 1);
  const limit = Math.min(50, Math.max(5, Number(sp.get("limit") ?? "15") || 15));
  const personId = (sp.get("personId") ?? "").trim();
  const status = (sp.get("status") ?? "").trim();
  const q = (sp.get("q") ?? "").trim();

  if (supervisedIds.length === 0) {
    return NextResponse.json({ requests: [], total: 0, page, limit, supervisedUsers: [] });
  }

  const targetIds =
    personId && supervisedIds.includes(personId) ? [personId] : supervisedIds;

  const where: Record<string, unknown> = {
    AND: [
      {
        OR: [
          { assignedPocId: { in: targetIds } },
          { requestedById: { in: targetIds } },
          { requestedForId: { in: targetIds } },
          { workers: { some: { userId: { in: targetIds } } } },
        ],
      },
      ...(status ? [{ status }] : []),
      ...(q
        ? [
            {
              OR: [
                { title: { contains: q, mode: "insensitive" } },
                { description: { contains: q, mode: "insensitive" } },
                { number: Number.isInteger(Number(q)) ? Number(q) : -1 },
              ],
            },
          ]
        : []),
    ],
  };

  const [rows, total, supervisedUsers] = await Promise.all([
    prisma.request.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      include: {
        category: { select: { id: true, name: true } },
        subCategory: { select: { id: true, name: true } },
        requestedBy: { select: { id: true, username: true, name: true } },
        requestedFor: { select: { id: true, username: true, name: true } },
        assignedPoc: { select: { id: true, username: true, name: true } },
      },
    }),
    prisma.request.count({ where }),
    prisma.appUser.findMany({
      where: { id: { in: supervisedIds } },
      orderBy: { name: "asc" },
      select: { id: true, username: true, name: true, primaryRole: true },
    }),
  ]);

  return NextResponse.json({
    requests: rows.map(serializeRequest),
    total,
    page,
    limit,
    supervisedUsers,
  });
}

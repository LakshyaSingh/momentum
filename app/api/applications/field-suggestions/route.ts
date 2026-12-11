import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { uniqueApplicationFieldValues } from "@/lib/applications-list";

/**
 * Distinct company, role and location values for the form's autocomplete.
 *
 * Separate from the search index on purpose: the index is skipped above
 * APPLICATIONS_CLIENT_INDEX_MAX rows, but the distinct values stay small (a
 * few thousand strings), so suggestions keep working at any list size.
 */
export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const where = { userId: user.id };
    const [companies, roles, locations] = await Promise.all([
      prisma.application.findMany({ where, distinct: ["company"], select: { company: true } }),
      prisma.application.findMany({ where, distinct: ["role"], select: { role: true } }),
      prisma.application.findMany({
        where: { ...where, location: { not: null } },
        distinct: ["location"],
        select: { location: true },
      }),
    ]);

    return NextResponse.json({
      companies: uniqueApplicationFieldValues(companies.map((r) => r.company)),
      roles: uniqueApplicationFieldValues(roles.map((r) => r.role)),
      locations: uniqueApplicationFieldValues(
        locations.map((r) => r.location).filter((v): v is string => Boolean(v)),
      ),
    });
  } catch {
    return NextResponse.json({ error: "Could not load suggestions" }, { status: 500 });
  }
}

import { NextResponse } from "next/server";

import { requireApiAdmin } from "@/lib/api/auth-handler";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const user = await requireApiAdmin();
  if (user instanceof Response) return user;

  try {
    const events = await prisma.growthAuditEvent.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return NextResponse.json({ ok: true, events });
  } catch {
    return NextResponse.json({
      ok: true,
      events: [],
      message: "Growth audit table unavailable",
    });
  }
}

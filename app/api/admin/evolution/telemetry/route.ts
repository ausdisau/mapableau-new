import { NextResponse } from "next/server";

import { withAuthorization } from "@/lib/auth/withAuthorization";
import { ingestEvolutionTelemetry } from "@/lib/evolution/telemetry/ingest";

/**
 * Admin-only telemetry ingest for synthetic / authorised lab events.
 * Live public ingest stays disabled until privacy review.
 */
export const POST = withAuthorization({ roles: ["ADMIN"] }, async (request) => {
  const body = await request.json().catch(() => null);
  const result = await ingestEvolutionTelemetry(body);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.status },
    );
  }
  return NextResponse.json({ ok: true, id: result.id });
});

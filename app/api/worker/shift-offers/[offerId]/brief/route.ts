import { NextResponse } from "next/server";

import { requireApiSession } from "@/lib/api/auth-handler";
import { readShiftBriefForWorker } from "@/lib/care/matching/live-commitment";

/**
 * GET /api/worker/shift-offers/:offerId/brief
 * The offered worker's shift-ready brief, gated by the participant's
 * exact-purpose consent. Each read records a disclosure receipt.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ offerId: string }> },
) {
  const worker = await requireApiSession();
  if (worker instanceof Response) return worker;
  const { offerId } = await params;
  const brief = await readShiftBriefForWorker({ offerId, workerUserId: worker.id });
  if (!brief.allowed) {
    return NextResponse.json({ error: brief.reason }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json(brief, { headers: { "Cache-Control": "no-store" } });
}

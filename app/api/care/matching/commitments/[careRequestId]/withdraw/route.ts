import { NextResponse } from "next/server";

import { requireApiSession } from "@/lib/api/auth-handler";
import { withdrawCareMatchCommitment } from "@/lib/care/matching/live-commitment";
import { getCareMatchingConfig } from "@/lib/config/care-matching";

/**
 * POST /api/care/matching/commitments/:careRequestId/withdraw
 * The participant withdraws before the worker accepts. Only their own requests.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ careRequestId: string }> },
) {
  const user = await requireApiSession();
  if (user instanceof Response) return user;
  // Withdrawing stays available even if new commitments are later switched off.
  if (!getCareMatchingConfig().liveData) {
    return NextResponse.json({ error: "There are no live requests to withdraw." }, { status: 404 });
  }
  try {
    const { careRequestId } = await params;
    const result = await withdrawCareMatchCommitment({ participantId: user.id, careRequestId });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Error && error.message === "COMMITMENT_NOT_FOUND") {
      return NextResponse.json({ error: "Request not found." }, { status: 404 });
    }
    console.error("[care-matching-withdraw]", error);
    return NextResponse.json({ error: "Could not withdraw. Please try again or talk to a person." }, { status: 500 });
  }
}

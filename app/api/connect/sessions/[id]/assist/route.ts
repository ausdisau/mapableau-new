import { z } from "zod";

import { requireApiSession } from "@/lib/api/auth-handler";
import { jsonError, jsonOk, zodErrorResponse } from "@/lib/api/response";
import { isConnectConferencingEnabled } from "@/lib/config/connect-conferencing";
import { proposeAccessibilityAssist } from "@/lib/connect/nerve-centre-assist";
import { getSandboxScenario } from "@/lib/connect/sandbox/scenarios";
import {
  ConnectSessionError,
  getConnectSession,
} from "@/lib/connect/session-service";

const BodySchema = z.object({
  secondsSinceLastResponse: z.number().min(0).max(3600),
});

type RouteContext = { params: Promise<{ id: string }> };

/**
 * Authorised accessibility / coordination assist proposals only.
 * Never autonomous clinical workflows, recording, or device control.
 */
export async function POST(req: Request, context: RouteContext) {
  if (!isConnectConferencingEnabled()) {
    return jsonError("Connect Conferencing is disabled", 404);
  }

  const user = await requireApiSession();
  if (user instanceof Response) return user;

  const { id } = await context.params;
  const body = await req.json().catch(() => ({}));
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) return zodErrorResponse(parsed.error);

  try {
    const session = await getConnectSession(id, user.id);
    const scenario = session.scenarioId
      ? getSandboxScenario(session.scenarioId)
      : undefined;
    const proposals = proposeAccessibilityAssist({
      turnTaking: {
        turnSeconds: session.turnTakingSeconds,
        responseSeconds: session.responseTimeSeconds,
        repairPrompts: scenario?.turnTaking.repairPrompts ?? [
          "Can you say that another way?",
        ],
      },
      secondsSinceLastResponse: parsed.data.secondsSinceLastResponse,
      aacPhrases: scenario?.aacPhrases ?? [],
    });
    return jsonOk({
      proposals,
      autonomous: false,
      notice:
        "Assist proposals only — humans decide. No recording, AI transcription, or device control.",
    });
  } catch (e) {
    if (e instanceof ConnectSessionError) {
      return jsonError(e.message, e.status);
    }
    return jsonError("Assist failed", 400);
  }
}

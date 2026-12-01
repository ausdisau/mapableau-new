import Link from "next/link";
import { notFound } from "next/navigation";

import { ConnectConsultationRoom } from "@/components/connect/ConnectConsultationRoom";
import { requireAuth } from "@/lib/auth/guards";
import { isConnectConferencingEnabled } from "@/lib/config/connect-conferencing";
import { getSandboxScenario } from "@/lib/connect/sandbox/scenarios";
import {
  ConnectSessionError,
  getConnectSession,
} from "@/lib/connect/session-service";

export const metadata = {
  title: "Connect Consultation Room | MapAble",
};

export default async function ConnectRoomPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const user = await requireAuth();
  if (!isConnectConferencingEnabled()) notFound();

  const { sessionId } = await params;
  try {
    const session = await getConnectSession(sessionId, user.id);
    const scenario = session.scenarioId
      ? getSandboxScenario(session.scenarioId)
      : undefined;

    return (
      <main>
        <ConnectConsultationRoom
          sessionId={sessionId}
          initialSession={session}
          aacPhrases={
            scenario?.aacPhrases ?? [
              "Yes",
              "No",
              "I need more time",
              "Please repeat that",
            ]
          }
          repairPrompts={
            scenario?.turnTaking.repairPrompts ?? [
              "Can you say that another way?",
              "Would you like more time to respond?",
            ]
          }
          simulateReconnect={scenario?.simulateReconnect ?? false}
        />
      </main>
    );
  } catch (e) {
    if (e instanceof ConnectSessionError && e.status === 404) notFound();
    return (
      <main className="mx-auto max-w-lg space-y-4 px-4 py-12">
        <h1 className="text-xl font-semibold">Unable to open room</h1>
        <p className="text-sm text-neutral-700">
          {e instanceof Error ? e.message : "Unknown error"}
        </p>
        <Link href="/connect/sandbox" className="text-sm underline">
          Back to sandbox
        </Link>
      </main>
    );
  }
}

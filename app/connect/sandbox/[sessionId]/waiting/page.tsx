import Link from "next/link";
import { notFound } from "next/navigation";

import { ConnectWaitingRoom } from "@/components/connect/ConnectWaitingRoom";
import { requireAuth } from "@/lib/auth/guards";
import { isConnectConferencingEnabled } from "@/lib/config/connect-conferencing";
import {
  ConnectSessionError,
  getConnectSession,
} from "@/lib/connect/session-service";

export const metadata = {
  title: "Connect Waiting Room | MapAble",
};

export default async function ConnectWaitingPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const user = await requireAuth();
  if (!isConnectConferencingEnabled()) notFound();

  const { sessionId } = await params;
  try {
    const session = await getConnectSession(sessionId, user.id);
    return (
      <main>
        <ConnectWaitingRoom sessionId={sessionId} initialSession={session} />
      </main>
    );
  } catch (e) {
    if (e instanceof ConnectSessionError && e.status === 404) notFound();
    return (
      <main className="mx-auto max-w-lg space-y-4 px-4 py-12">
        <h1 className="text-xl font-semibold">Unable to open waiting room</h1>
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

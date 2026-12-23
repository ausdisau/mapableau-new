import Link from "next/link";

import { ConnectSandboxPicker } from "@/components/connect/ConnectSandboxPicker";
import { requireAuth } from "@/lib/auth/guards";
import { isConnectConferencingEnabled } from "@/lib/config/connect-conferencing";
import { CONNECT_SANDBOX_SCENARIOS } from "@/lib/connect/sandbox/scenarios";

export const metadata = {
  title: "Connect Conferencing Sandbox | MapAble",
  description:
    "Synthetic one-to-one consultation sandbox for MapAble Connect Conferencing.",
};

export default async function ConnectSandboxPage() {
  await requireAuth();

  if (!isConnectConferencingEnabled()) {
    return (
      <main className="mx-auto max-w-lg space-y-4 px-4 py-12">
        <h1 className="text-2xl font-semibold">Connect Conferencing</h1>
        <p className="text-sm text-neutral-700">
          This sandbox is disabled. Set{" "}
          <code className="rounded bg-neutral-100 px-1">
            MAPABLE_CONNECT_CONFERENCING_ENABLED=true
          </code>{" "}
          to preview. Recording and AI processing remain off by default.
        </p>
        <Link href="/dashboard" className="text-sm underline">
          Back to dashboard
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <header className="mb-8 space-y-2">
        <p className="text-sm font-medium text-teal-900">
          MapAble Connect Conferencing v0.1
        </p>
        <h1 className="text-3xl font-semibold text-neutral-900">
          Synthetic consultation sandbox
        </h1>
        <p className="text-sm text-neutral-700">
          Accessibility-first one-to-one practice sessions. No live patients.
          Media plane is separate from this Vercel control plane.
        </p>
      </header>
      <ConnectSandboxPicker scenarios={CONNECT_SANDBOX_SCENARIOS} />
    </main>
  );
}

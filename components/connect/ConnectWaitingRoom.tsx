"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import type { ConnectSessionSnapshot } from "@/lib/connect/session-service";

export function ConnectWaitingRoom({
  sessionId,
  initialSession,
}: {
  sessionId: string;
  initialSession: ConnectSessionSnapshot;
}) {
  const router = useRouter();
  const [session, setSession] = useState(initialSession);
  const [consentOk, setConsentOk] = useState(false);
  const [statusMessage, setStatusMessage] = useState("Waiting room ready.");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/connect/sessions/${sessionId}`);
    const data = (await res.json()) as {
      session?: ConnectSessionSnapshot;
      error?: string;
    };
    if (res.ok && data.session) setSession(data.session);
  }, [sessionId]);

  useEffect(() => {
    const id = window.setInterval(() => {
      void refresh();
    }, 5000);
    return () => window.clearInterval(id);
  }, [refresh]);

  async function acknowledgeConsent() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/connect/sessions/${sessionId}/consent/acknowledge`,
        { method: "POST" },
      );
      const data = (await res.json()) as {
        session?: ConnectSessionSnapshot;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "Consent failed");
      if (data.session) setSession(data.session);
      setConsentOk(true);
      setStatusMessage(
        "Participation acknowledged. Recording and AI processing remain off.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Consent failed");
    } finally {
      setBusy(false);
    }
  }

  async function ensureCounterpart() {
    const res = await fetch(
      `/api/connect/sessions/${sessionId}/counterpart`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
    );
    const data = (await res.json()) as {
      session?: ConnectSessionSnapshot;
      error?: string;
    };
    if (!res.ok) throw new Error(data.error ?? "Counterpart join failed");
    if (data.session) setSession(data.session);
    return data.session;
  }

  async function admitAndEnter() {
    setBusy(true);
    setError(null);
    try {
      const updated = (await ensureCounterpart()) ?? session;
      const participant = updated.participants.find(
        (p) => p.role === "participant",
      );
      if (!participant) throw new Error("Participant seat missing");

      const admitRes = await fetch(
        `/api/connect/sessions/${sessionId}/admit`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targetUserId: participant.userId }),
        },
      );
      const admitData = (await admitRes.json()) as {
        session?: ConnectSessionSnapshot;
        error?: string;
      };
      if (!admitRes.ok) throw new Error(admitData.error ?? "Admit failed");
      setStatusMessage("Admitted. Entering consultation room.");
      router.push(`/connect/sandbox/${sessionId}/room`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Admit failed");
      setBusy(false);
    }
  }

  async function revokeConsent() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/connect/sessions/${sessionId}/consent/revoke`,
        { method: "POST" },
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Revoke failed");
      setStatusMessage("Consent revoked. Session terminated.");
      router.push("/connect/sandbox");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Revoke failed");
      setBusy(false);
    }
  }

  const terminated =
    session.waitingState === "terminated" || session.status === "terminated";

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-8">
      <header className="space-y-2">
        <p className="text-sm font-medium text-teal-900">
          MapAble Connect Conferencing · Synthetic sandbox
        </p>
        <h1 className="text-2xl font-semibold text-neutral-900">Waiting room</h1>
        <p className="text-sm text-neutral-700">{session.policyNotice}</p>
      </header>

      <div
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {statusMessage}
      </div>

      {error ? (
        <p className="rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900" role="alert">
          {error}
        </p>
      ) : null}

      <section
        aria-labelledby="identities-heading"
        className="rounded-lg border border-neutral-200 bg-white p-4"
      >
        <h2 id="identities-heading" className="text-base font-semibold">
          Visible participant identities
        </h2>
        <ul className="mt-3 space-y-2">
          {session.participants.map((p) => (
            <li key={`${p.userId}-${p.role}`} className="text-sm">
              <span className="font-medium">
                {p.identityVisible
                  ? p.displayName ?? "Participant"
                  : "Identity hidden"}
              </span>
              <span className="text-neutral-600">
                {" "}
                · {p.role.replaceAll("_", " ")} · {p.waitingStatus ?? "waiting"}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section
        aria-labelledby="privacy-heading"
        className="rounded-lg border border-neutral-200 bg-neutral-50 p-4"
      >
        <h2 id="privacy-heading" className="text-base font-semibold">
          Privacy controls
        </h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-neutral-800">
          <li>Recording disabled by default and not available in this sandbox.</li>
          <li>AI transcription and external AI processing are off.</li>
          <li>Camera and microphone default off in low-bandwidth scenarios.</li>
          <li>You may revoke participation consent at any time to end the room.</li>
        </ul>
      </section>

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <button
          type="button"
          className="min-h-11 rounded bg-teal-800 px-4 py-2 text-sm font-medium text-white hover:bg-teal-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 disabled:opacity-60"
          disabled={busy || consentOk || terminated}
          onClick={() => void acknowledgeConsent()}
        >
          Acknowledge participation
        </button>
        <button
          type="button"
          className="min-h-11 rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-700 focus-visible:ring-offset-2 disabled:opacity-60"
          disabled={busy || !consentOk || terminated}
          onClick={() => void admitAndEnter()}
        >
          Admit and enter room
        </button>
        <button
          type="button"
          className="min-h-11 rounded border border-red-700 px-4 py-2 text-sm font-medium text-red-800 hover:bg-red-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2 disabled:opacity-60"
          disabled={busy || terminated}
          onClick={() => void revokeConsent()}
        >
          Revoke consent and end
        </button>
        <Link
          href="/connect/sandbox"
          className="inline-flex min-h-11 items-center justify-center rounded border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-900 hover:bg-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
        >
          Back to scenarios
        </Link>
      </div>
    </div>
  );
}

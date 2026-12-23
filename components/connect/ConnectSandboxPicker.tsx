"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import type { ConnectSandboxScenario } from "@/lib/connect/sandbox/scenarios";

export function ConnectSandboxPicker({
  scenarios,
}: {
  scenarios: readonly ConnectSandboxScenario[];
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function startScenario(scenarioId: string) {
    setBusyId(scenarioId);
    setError(null);
    try {
      const res = await fetch("/api/connect/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenarioId }),
      });
      const data = (await res.json()) as {
        error?: string;
        session?: { id: string };
        reconnectToken?: string;
      };
      if (!res.ok || !data.session) {
        throw new Error(data.error ?? "Could not create sandbox session");
      }
      if (data.reconnectToken) {
        sessionStorage.setItem(
          `connect-reconnect:${data.session.id}`,
          data.reconnectToken,
        );
      }
      router.push(`/connect/sandbox/${data.session.id}/waiting`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-neutral-700" role="note">
        Synthetic consultation scenarios only. No real clinical records or live
        patients. Recording, AI transcription, and external AI processing stay
        off.
      </p>
      {error ? (
        <p className="rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900" role="alert">
          {error}
        </p>
      ) : null}
      <ul className="space-y-4" aria-label="Sandbox scenarios">
        {scenarios.map((scenario) => (
          <li
            key={scenario.id}
            className="rounded-lg border border-neutral-200 bg-white p-4 shadow-sm"
          >
            <h2 className="text-lg font-semibold text-neutral-900">
              {scenario.title}
            </h2>
            <p className="mt-1 text-sm text-neutral-700">{scenario.description}</p>
            <p className="mt-2 text-xs text-neutral-600">
              Policy: {scenario.policyKind} · Counterpart:{" "}
              {scenario.counterpartRole}
              {scenario.lowBandwidth ? " · Low bandwidth" : ""}
              {scenario.simulateReconnect ? " · Reconnect drill" : ""}
            </p>
            <button
              type="button"
              className="mt-4 min-h-11 rounded bg-teal-800 px-4 py-2 text-sm font-medium text-white hover:bg-teal-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 disabled:opacity-60"
              disabled={busyId !== null}
              aria-busy={busyId === scenario.id}
              onClick={() => startScenario(scenario.id)}
            >
              {busyId === scenario.id ? "Starting…" : "Start synthetic session"}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

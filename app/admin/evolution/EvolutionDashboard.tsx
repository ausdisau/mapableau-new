"use client";

import { useCallback, useEffect, useState } from "react";

type EvolutionStatus = {
  ok: boolean;
  flags: {
    enabled: boolean;
    pausedEnv: boolean;
    pausedDb: boolean;
    telemetryLive: boolean;
    investigationEnabled: boolean;
    repairEnabled: boolean;
    autonomousRelease: boolean;
    repairBudgetUnits: number;
    repairTimeoutSeconds: number;
  };
  control: {
    paused: boolean;
    pauseReason: string | null;
    pausedAt: string | null;
  };
  lastSuccessByKind: Record<string, string | null>;
  jobs: Array<{
    id: string;
    jobKind: string;
    status: string;
    finishedAt: string | null;
    lastError: string | null;
  }>;
  findings: Array<{
    id: string;
    title: string;
    status: string;
    summary: string;
    highImpact: boolean;
    hypotheses: Array<{ id: string; statement: string; status: string }>;
  }>;
  repairs: Array<{
    id: string;
    status: string;
    branchName: string | null;
    draftPrUrl: string | null;
    previewUrl: string | null;
    denialReason: string | null;
    costUnits: number;
  }>;
  lessons: Array<{ id: string; topic: string; summary: string }>;
};

function formatWhen(value: string | null | undefined) {
  if (!value) return "Never";
  try {
    return new Date(value).toLocaleString("en-AU", {
      timeZone: "Australia/Sydney",
    });
  } catch {
    return value;
  }
}

export function EvolutionDashboard() {
  const [data, setData] = useState<EvolutionStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [announce, setAnnounce] = useState("");

  const load = useCallback(async () => {
    setError(null);
    const res = await fetch("/api/admin/evolution/status");
    if (!res.ok) {
      setError("Unable to load Evolution status.");
      return;
    }
    const json = (await res.json()) as EvolutionStatus;
    setData(json);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function togglePause(paused: boolean) {
    setBusy(true);
    setAnnounce("");
    try {
      const res = await fetch("/api/admin/evolution/pause", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paused,
          reason: paused ? "admin_emergency_pause" : "admin_resume",
        }),
      });
      if (!res.ok) {
        setError("Pause control failed.");
        setAnnounce("Pause control failed.");
        return;
      }
      setAnnounce(paused ? "Evolution paused." : "Evolution resumed.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!data && !error) {
    return <p className="p-6 text-sm text-muted-foreground">Loading Evolution status…</p>;
  }

  if (error && !data) {
    return (
      <div className="space-y-4 p-6" role="alert">
        <p className="text-sm text-red-700">{error}</p>
        <button
          type="button"
          className="rounded border px-3 py-2 text-sm"
          onClick={() => void load()}
        >
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const paused = data.flags.pausedEnv || data.control.paused;

  return (
    <div className="space-y-8 p-6">
      <div className="sr-only" aria-live="polite">
        {announce}
      </div>

      <header>
        <h1 className="font-heading text-2xl font-bold">MapAble Evolution</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          Administrator view of experience intelligence jobs, findings, draft
          repairs, and governance controls. Autonomous production release is
          disabled by default. Automated accessibility checks are necessary but
          insufficient for WCAG 2.2 AA conformance.
        </p>
      </header>

      <section
        aria-labelledby="emergency-controls-heading"
        className="rounded-lg border p-4"
      >
        <h2 id="emergency-controls-heading" className="font-heading text-lg font-semibold">
          Emergency controls
        </h2>
        <p className="mt-2 text-sm">
          Status:{" "}
          <span className="font-medium">{paused ? "Paused" : "Running (if enabled)"}</span>
          {data.control.pauseReason ? ` — ${data.control.pauseReason}` : ""}
        </p>
        <div className="mt-3 flex flex-wrap gap-3">
          <button
            type="button"
            className="rounded bg-red-700 px-3 py-2 text-sm text-white disabled:opacity-50"
            disabled={busy || paused}
            onClick={() => void togglePause(true)}
          >
            Emergency pause
          </button>
          <button
            type="button"
            className="rounded border px-3 py-2 text-sm disabled:opacity-50"
            disabled={busy || !paused}
            onClick={() => void togglePause(false)}
          >
            Resume
          </button>
        </div>
      </section>

      <section aria-labelledby="flags-heading" className="space-y-3">
        <h2 id="flags-heading" className="font-heading text-lg font-semibold">
          Cost and execution limits
        </h2>
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          <li>Enabled: {String(data.flags.enabled)}</li>
          <li>Telemetry live: {String(data.flags.telemetryLive)}</li>
          <li>Investigation: {String(data.flags.investigationEnabled)}</li>
          <li>Repair: {String(data.flags.repairEnabled)}</li>
          <li>Autonomous release: {String(data.flags.autonomousRelease)}</li>
          <li>Repair budget units: {data.flags.repairBudgetUnits}</li>
          <li>Repair timeout seconds: {data.flags.repairTimeoutSeconds}</li>
        </ul>
      </section>

      <section aria-labelledby="jobs-heading" className="space-y-3">
        <h2 id="jobs-heading" className="font-heading text-lg font-semibold">
          Scheduled agent status
        </h2>
        <ul className="divide-y rounded-md border">
          {Object.entries(data.lastSuccessByKind).map(([kind, when]) => (
            <li key={kind} className="px-4 py-3 text-sm">
              <span className="font-medium">{kind}</span>
              <span className="ml-2 text-muted-foreground">
                Last success: {formatWhen(when)} (Australia/Sydney)
              </span>
            </li>
          ))}
        </ul>
        <h3 className="text-sm font-semibold">Recent leases</h3>
        <ul className="divide-y rounded-md border">
          {data.jobs.length === 0 ? (
            <li className="px-4 py-3 text-sm text-muted-foreground">No jobs yet.</li>
          ) : (
            data.jobs.map((job) => (
              <li key={job.id} className="px-4 py-3 text-sm">
                {job.jobKind} — {job.status}
                {job.lastError ? ` — ${job.lastError}` : ""}
              </li>
            ))
          )}
        </ul>
      </section>

      <section aria-labelledby="findings-heading" className="space-y-3">
        <h2 id="findings-heading" className="font-heading text-lg font-semibold">
          Findings and hypotheses
        </h2>
        <ul className="divide-y rounded-md border">
          {data.findings.length === 0 ? (
            <li className="px-4 py-3 text-sm text-muted-foreground">No findings.</li>
          ) : (
            data.findings.map((f) => (
              <li key={f.id} className="space-y-1 px-4 py-3 text-sm">
                <p className="font-medium">
                  {f.title}{" "}
                  <span className="text-muted-foreground">({f.status})</span>
                  {f.highImpact ? " · high impact" : ""}
                </p>
                <p className="text-muted-foreground">{f.summary}</p>
                {f.hypotheses.length > 0 && (
                  <ul className="list-disc pl-5">
                    {f.hypotheses.map((h) => (
                      <li key={h.id}>
                        {h.status}: {h.statement}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))
          )}
        </ul>
      </section>

      <section aria-labelledby="repairs-heading" className="space-y-3">
        <h2 id="repairs-heading" className="font-heading text-lg font-semibold">
          Branches, draft PRs, and evaluations
        </h2>
        <ul className="divide-y rounded-md border">
          {data.repairs.length === 0 ? (
            <li className="px-4 py-3 text-sm text-muted-foreground">No repair runs.</li>
          ) : (
            data.repairs.map((r) => (
              <li key={r.id} className="px-4 py-3 text-sm">
                <p>
                  {r.status}
                  {r.branchName ? ` · ${r.branchName}` : ""}
                  {` · cost ${r.costUnits}`}
                </p>
                {r.draftPrUrl ? (
                  <p>
                    Draft PR:{" "}
                    <a className="underline" href={r.draftPrUrl}>
                      {r.draftPrUrl}
                    </a>
                  </p>
                ) : null}
                {r.previewUrl ? (
                  <p>
                    Preview:{" "}
                    <a className="underline" href={r.previewUrl}>
                      {r.previewUrl}
                    </a>
                  </p>
                ) : null}
                {r.denialReason ? (
                  <p className="text-muted-foreground">Denied: {r.denialReason}</p>
                ) : null}
              </li>
            ))
          )}
        </ul>
      </section>

      <section aria-labelledby="lessons-heading" className="space-y-3">
        <h2 id="lessons-heading" className="font-heading text-lg font-semibold">
          Failed experiments and lessons
        </h2>
        <ul className="divide-y rounded-md border">
          {data.lessons.length === 0 ? (
            <li className="px-4 py-3 text-sm text-muted-foreground">No lessons yet.</li>
          ) : (
            data.lessons.map((l) => (
              <li key={l.id} className="px-4 py-3 text-sm">
                <span className="font-medium">{l.topic}</span> — {l.summary}
              </li>
            ))
          )}
        </ul>
      </section>
    </div>
  );
}

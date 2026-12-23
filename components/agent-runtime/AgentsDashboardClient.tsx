"use client";

import { useCallback, useState } from "react";

type RuntimeStatus = {
  enabled: boolean;
  emergencyPaused: boolean;
  cronEnabled: boolean;
  liveExecutionEnabled: boolean;
  openAiAutomationsEnabled: boolean;
  openaiToolPolicy: { exposeAutomationsToolToLlm: boolean; reason: string };
  limits: Record<string, number>;
  agents: Array<{
    key: string;
    displayName: string;
    kind: string;
    lifecycle: string;
    tokensSpent: number;
  }>;
  jobs: Array<{
    id: string;
    agentKey: string;
    jobType: string;
    status: string;
    idempotencyKey: string;
  }>;
  scheduleRequests: Array<{
    id: string;
    agentKey: string;
    runAt: string;
    status: string;
    reason: string;
  }>;
  audits: Array<{ id: string; action: string; actor: string; createdAt: string }>;
  budgets: { globalSpent: number };
  outboxPending: number;
};

export function AgentsDashboardClient({
  initialStatus,
}: {
  initialStatus: RuntimeStatus;
}) {
  const [status, setStatus] = useState(initialStatus);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/agent-runtime/status");
      const data = (await res.json()) as { status?: RuntimeStatus; error?: string };
      if (data.status) setStatus(data.status);
      else setMessage(data.error ?? "Refresh failed");
    } finally {
      setBusy(false);
    }
  }, []);

  const pause = useCallback(
    async (pauseFlag: boolean) => {
      setBusy(true);
      try {
        const res = await fetch("/api/admin/agent-runtime/pause", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pause: pauseFlag }),
        });
        const data = (await res.json()) as { message?: string };
        setMessage(data.message ?? "Pause updated");
        await refresh();
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  const decide = useCallback(
    async (requestId: string, decision: "approved" | "rejected") => {
      setBusy(true);
      try {
        const res = await fetch("/api/admin/agent-runtime/schedule-requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ requestId, decision }),
        });
        const data = (await res.json()) as { ok: boolean; error?: string };
        setMessage(data.ok ? `Schedule ${decision}` : data.error ?? "Failed");
        await refresh();
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  const cancelJob = useCallback(
    async (jobId: string) => {
      setBusy(true);
      try {
        const res = await fetch("/api/admin/agent-runtime/cancel", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId }),
        });
        const data = (await res.json()) as { ok: boolean };
        setMessage(data.ok ? "Job cancelled" : "Cancel failed");
        await refresh();
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-6">
      <header className="space-y-2">
        <h1 className="font-heading text-2xl font-bold">AD Agent Runtime</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Shared activation harness for MapAble Evolution and AD Growth. Live
          execution and OpenAI automations are disabled by default. Agents may
          request future activation but cannot change governance or publish
          without human approval.
        </p>
      </header>

      {message ? (
        <p role="status" className="rounded-lg border px-3 py-2 text-sm">
          {message}
        </p>
      ) : null}

      <section aria-labelledby="runtime-status-heading" className="space-y-3">
        <h2 id="runtime-status-heading" className="text-lg font-semibold">
          Runtime status
        </h2>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Enabled</dt>
            <dd>{status.enabled ? "yes" : "no (default)"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Emergency pause</dt>
            <dd>{status.emergencyPaused ? "active" : "off"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Cron</dt>
            <dd>{status.cronEnabled ? "enabled" : "disabled"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Live execution</dt>
            <dd>{status.liveExecutionEnabled ? "enabled" : "disabled"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">OpenAI automations</dt>
            <dd>{status.openAiAutomationsEnabled ? "enabled" : "disabled"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Global tokens spent</dt>
            <dd>{status.budgets.globalSpent}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-muted-foreground">LLM automations tool</dt>
            <dd>{status.openaiToolPolicy.reason}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className="min-h-11 rounded-lg border px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#F8C51C]/40"
            onClick={() => void refresh()}
            disabled={busy}
          >
            Refresh
          </button>
          <button
            type="button"
            className="min-h-11 rounded-lg border px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#F8C51C]/40"
            onClick={() => void pause(true)}
            disabled={busy}
          >
            Emergency pause
          </button>
          <button
            type="button"
            className="min-h-11 rounded-lg border px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#F8C51C]/40"
            onClick={() => void pause(false)}
            disabled={busy}
          >
            Clear in-process pause
          </button>
        </div>
      </section>

      <section aria-labelledby="registry-heading" className="space-y-3">
        <h2 id="registry-heading" className="text-lg font-semibold">
          Agent registry
        </h2>
        <ul className="space-y-2 text-sm">
          {status.agents.map((a) => (
            <li key={a.key} className="rounded-lg border px-3 py-2">
              <span className="font-medium">{a.displayName}</span>
              <span className="text-muted-foreground">
                {" "}
                — {a.key} — {a.lifecycle} — {a.tokensSpent} tokens
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="jobs-heading" className="space-y-3">
        <h2 id="jobs-heading" className="text-lg font-semibold">
          Job queue
        </h2>
        {status.jobs.length === 0 ? (
          <p className="text-sm text-muted-foreground">No jobs yet.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {status.jobs.map((j) => (
              <li key={j.id} className="rounded-lg border px-3 py-2">
                <p>
                  {j.agentKey} / {j.jobType} — {j.status}
                </p>
                <p className="text-muted-foreground">{j.idempotencyKey}</p>
                {j.status === "pending" ||
                j.status === "leased" ||
                j.status === "running" ? (
                  <button
                    type="button"
                    className="mt-2 min-h-11 rounded-lg border px-3 font-semibold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#F8C51C]/40"
                    onClick={() => void cancelJob(j.id)}
                    disabled={busy}
                  >
                    Cancel job
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="sched-heading" className="space-y-3">
        <h2 id="sched-heading" className="text-lg font-semibold">
          Schedule requests
        </h2>
        {status.scheduleRequests.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No self-schedule requests. Agents cannot approve their own requests.
          </p>
        ) : (
          <ul className="space-y-2 text-sm">
            {status.scheduleRequests.map((r) => (
              <li key={r.id} className="rounded-lg border px-3 py-2">
                <p>
                  {r.agentKey} — {r.status} — run {r.runAt}
                </p>
                <p className="text-muted-foreground">{r.reason}</p>
                {r.status === "pending" ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="min-h-11 rounded-lg border px-3 font-semibold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#F8C51C]/40"
                      onClick={() => void decide(r.id, "approved")}
                      disabled={busy}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="min-h-11 rounded-lg border px-3 font-semibold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#F8C51C]/40"
                      onClick={() => void decide(r.id, "rejected")}
                      disabled={busy}
                    >
                      Reject
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="audit-heading" className="space-y-3">
        <h2 id="audit-heading" className="text-lg font-semibold">
          Audit
        </h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          {status.audits.map((e) => (
            <li key={e.id}>
              <time dateTime={e.createdAt}>{e.createdAt}</time> — {e.action} (
              {e.actor})
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

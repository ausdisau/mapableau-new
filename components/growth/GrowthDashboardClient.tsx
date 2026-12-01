"use client";

import { useCallback, useState } from "react";

import type { GrowthDashboardStatus } from "@/lib/growth/services/status";

type Props = {
  initialStatus: GrowthDashboardStatus;
};

export function GrowthDashboardClient({ initialStatus }: Props) {
  const [status, setStatus] = useState(initialStatus);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/growth/status");
      const data = (await res.json()) as {
        ok: boolean;
        status?: GrowthDashboardStatus;
        error?: string;
      };
      if (!res.ok || !data.status) {
        setMessage(data.error ?? "Failed to refresh status");
        return;
      }
      setStatus(data.status);
    } finally {
      setBusy(false);
    }
  }, []);

  const approve = useCallback(
    async (draftId: string) => {
      setBusy(true);
      setMessage(null);
      try {
        const res = await fetch("/api/admin/growth/approvals", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ draftId, action: "approve" }),
        });
        const data = (await res.json()) as { ok: boolean; error?: string };
        setMessage(
          data.ok ? "Draft approved" : data.error ?? "Approval failed",
        );
        await refresh();
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  const requestPause = useCallback(async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/growth/pause", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestPause: true }),
      });
      const data = (await res.json()) as { message?: string };
      setMessage(data.message ?? "Pause request recorded");
    } finally {
      setBusy(false);
    }
  }, []);

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-6">
      <header className="space-y-2">
        <h1 className="font-heading text-2xl font-bold">
          MapAble Growth Engine
        </h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Brand-scoped marketing intelligence with Metricool as the analytics
          and approved publishing gateway. Live publishing and scheduled
          external operations are disabled by default. Participant and care
          records stay outside this subsystem.
        </p>
      </header>

      {message ? (
        <p role="status" className="rounded-lg border px-3 py-2 text-sm">
          {message}
        </p>
      ) : null}

      <section aria-labelledby="connection-heading" className="space-y-3">
        <h2 id="connection-heading" className="text-lg font-semibold">
          Connection status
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
            <dt className="text-muted-foreground">Provider requested</dt>
            <dd>{status.provider.requested}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Provider effective</dt>
            <dd>{status.provider.effective}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-muted-foreground">Resolution</dt>
            <dd>{status.provider.reason}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Cron</dt>
            <dd>{status.cronEnabled ? "enabled" : "disabled (default)"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Live publish</dt>
            <dd>
              {status.livePublishEnabled ? "enabled" : "disabled (default)"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Ad spend</dt>
            <dd>
              {status.adSpendEnabled ? "enabled" : "disabled (default)"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">REST credentials</dt>
            <dd>
              {status.restCredentialsConfigured
                ? "configured"
                : "not configured"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Database</dt>
            <dd>
              {status.dbAvailable
                ? "reachable"
                : "tables unavailable — apply migration before ingest"}
            </dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className="min-h-11 rounded-lg border px-4 text-sm font-semibold underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#F8C51C]/40"
            onClick={() => void refresh()}
            disabled={busy}
          >
            Refresh status
          </button>
          <button
            type="button"
            className="min-h-11 rounded-lg border px-4 text-sm font-semibold underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#F8C51C]/40"
            onClick={() => void requestPause()}
            disabled={busy}
          >
            Request emergency pause
          </button>
        </div>
      </section>

      <section aria-labelledby="channels-heading" className="space-y-3">
        <h2 id="channels-heading" className="text-lg font-semibold">
          Brand and channel inventory
        </h2>
        {status.brands.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No brands stored yet. Run synthetic ingest after enabling Growth and
            applying the migration, or use provider discovery via the brands
            API.
          </p>
        ) : (
          <ul className="space-y-2 text-sm">
            {status.brands.map((b) => (
              <li key={b.id} className="rounded-lg border px-3 py-2">
                <span className="font-medium">{b.name}</span>
                <span className="text-muted-foreground">
                  {" "}
                  — {b.externalBrandId} —{" "}
                  {b.connected ? "connected" : "disconnected"} —{" "}
                  {b.channelCount} channels
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="metrics-heading" className="space-y-3">
        <h2 id="metrics-heading" className="text-lg font-semibold">
          Metric snapshots
        </h2>
        {status.recentSnapshots.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No snapshots yet. Provenance badges will show synthetic, partial,
            missing, unsupported, or verified live.
          </p>
        ) : (
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Recent growth metric snapshots</caption>
            <thead>
              <tr>
                <th scope="col" className="py-1">
                  Brand
                </th>
                <th scope="col" className="py-1">
                  Metric
                </th>
                <th scope="col" className="py-1">
                  Value
                </th>
                <th scope="col" className="py-1">
                  Provenance
                </th>
              </tr>
            </thead>
            <tbody>
              {status.recentSnapshots.map((s) => (
                <tr key={s.id} className="border-t">
                  <td className="py-1">{s.brandName}</td>
                  <td className="py-1">{s.metricKey}</td>
                  <td className="py-1">
                    {s.value === null ? "—" : s.value}
                  </td>
                  <td className="py-1">{s.provenance}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section aria-labelledby="queue-heading" className="space-y-3">
        <h2 id="queue-heading" className="text-lg font-semibold">
          Content queue
        </h2>
        {status.drafts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No drafts. Weekly brief creates accessible drafts that require
            human approval before any external schedule.
          </p>
        ) : (
          <ul className="space-y-3">
            {status.drafts.map((d) => (
              <li key={d.id} className="rounded-lg border px-3 py-3 text-sm">
                <p className="font-medium">
                  {d.brandName} — {d.state}
                </p>
                <p className="mt-1 text-muted-foreground">{d.textPreview}</p>
                {d.state === "draft" || d.state === "reviewed" ? (
                  <button
                    type="button"
                    className="mt-2 min-h-11 rounded-lg border px-3 font-semibold underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#F8C51C]/40"
                    onClick={() => void approve(d.id)}
                    disabled={busy}
                  >
                    Editorial approve
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="experiments-heading" className="space-y-3">
        <h2 id="experiments-heading" className="text-lg font-semibold">
          Experiment evidence
        </h2>
        {status.experiments.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No experiments recorded.
          </p>
        ) : (
          <ul className="space-y-2 text-sm">
            {status.experiments.map((e) => (
              <li key={e.id}>
                {e.name} — {e.status} ({e.brandName})
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="approvals-heading" className="space-y-3">
        <h2 id="approvals-heading" className="text-lg font-semibold">
          Approvals
        </h2>
        {status.approvals.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No approvals yet. Editing content after approval invalidates the
            binding.
          </p>
        ) : (
          <ul className="space-y-2 text-sm">
            {status.approvals.map((a) => (
              <li key={a.id}>
                Draft {a.draftId.slice(0, 8)}… — hash {a.contentHash.slice(0, 12)}
                … — {a.revokedAt ? "revoked" : "active"}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="audit-heading" className="space-y-3">
        <h2 id="audit-heading" className="text-lg font-semibold">
          Audit
        </h2>
        {status.auditEvents.length === 0 ? (
          <p className="text-sm text-muted-foreground">No audit events yet.</p>
        ) : (
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            {status.auditEvents.map((e) => (
              <li key={e.id}>
                <time dateTime={e.createdAt}>{e.createdAt}</time> — {e.action}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section aria-labelledby="mcp-heading" className="space-y-3">
        <h2 id="mcp-heading" className="text-lg font-semibold">
          Metricool MCP (assisted only)
        </h2>
        <p className="text-sm text-muted-foreground">
          MCP URL: {status.mcpGuide.url}. Not used for unattended cron. REST
          requires Advanced or Custom; MCP works on any plan including Free.
        </p>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {status.mcpGuide.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}

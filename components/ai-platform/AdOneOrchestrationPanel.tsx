import Link from "next/link";

import { listAiCapabilities } from "@/lib/ai/platform/capabilities/registry";
import { adOneOrchestrationFlags } from "@/lib/ai/platform/orchestration/config/flags";
import {
  isOrchestrationKilled,
  listDurableKillRecords,
} from "@/lib/ai/platform/orchestration/durable-kill";
import { getAgentRuntimeDashboardStatus } from "@/lib/ai/platform/orchestration/status";

/**
 * Server-rendered AD One control panel (WCAG 2.2 AA — text status, no colour-only).
 * Does not enable autonomous execution.
 */
export function AdOneOrchestrationPanel() {
  const status = getAgentRuntimeDashboardStatus();
  const kill = isOrchestrationKilled();
  const durableKills = listDurableKillRecords().filter((r) => r.engaged);
  const growthCaps = listAiCapabilities().filter(
    (c) =>
      c.purposeDomain === "growth" ||
      c.purposeDomain === "evolution" ||
      c.purposeDomain === "development",
  );

  return (
    <section
      className="space-y-4 rounded border p-4"
      aria-labelledby="ad-one-orchestration-heading"
    >
      <header className="space-y-1">
        <h2
          id="ad-one-orchestration-heading"
          className="font-heading text-xl font-semibold"
        >
          AD One orchestration
        </h2>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Shared durable activation for Growth/Evolution/development
          capabilities. Production automation stays off unless flags are
          explicitly enabled. Non-AI and human-approval paths remain available.
        </p>
      </header>

      <p className="sr-only" role="status" aria-live="polite">
        Orchestration{" "}
        {adOneOrchestrationFlags.isEnabled() ? "enabled" : "disabled"}; live
        execution{" "}
        {adOneOrchestrationFlags.isLiveExecutionEnabled()
          ? "enabled"
          : "disabled"}
        ; kill state{" "}
        {kill.killed
          ? `engaged (${kill.reasons.join("; ")})`
          : durableKills.length > 0
            ? `ledger engaged (${durableKills.length})`
            : "clear"}
        ; {status.jobs.length} jobs, {status.leases.length} leases,{" "}
        {status.scheduleRequests.filter((s) => s.status === "pending").length}{" "}
        pending schedules.
      </p>

      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded border p-3">
          <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Master flag
          </dt>
          <dd className="mt-1 font-medium">
            {adOneOrchestrationFlags.isEnabled() ? "enabled" : "disabled (default)"}
          </dd>
        </div>
        <div className="rounded border p-3">
          <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Live execution
          </dt>
          <dd className="mt-1 font-medium">
            {adOneOrchestrationFlags.isLiveExecutionEnabled()
              ? "enabled"
              : "disabled (default)"}
          </dd>
        </div>
        <div className="rounded border p-3">
          <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Kill / pause
          </dt>
          <dd className="mt-1 font-medium">
            {kill.killed
              ? `engaged — ${kill.reasons.join("; ")}`
              : durableKills.length > 0
                ? `ledger engaged (${durableKills.length})`
                : "clear"}
          </dd>
        </div>
        <div className="rounded border p-3">
          <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Queue snapshot
          </dt>
          <dd className="mt-1 font-medium">
            {status.jobs.length} jobs · {status.leases.length} leases ·{" "}
            {status.scheduleRequests.filter((s) => s.status === "pending").length}{" "}
            pending schedules
          </dd>
        </div>
      </dl>

      {/* tabIndex required for axe scrollable-region-focusable (WCAG 2.1.1). */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard access for overflow scroll */}
      <div
        className="overflow-x-auto rounded border"
        role="region"
        tabIndex={0}
        aria-label="AD One purpose-domain capabilities table; scroll horizontally if needed"
      >
        <table className="w-full min-w-[48rem] border-collapse text-left text-sm">
          <caption className="sr-only">
            AD One purpose-domain capabilities with authority and kill state
          </caption>
          <thead className="bg-muted/40">
            <tr>
              <th scope="col" className="p-3 font-semibold">
                Capability
              </th>
              <th scope="col" className="p-3 font-semibold">
                Purpose domain
              </th>
              <th scope="col" className="p-3 font-semibold">
                Authority
              </th>
              <th scope="col" className="p-3 font-semibold">
                Flag
              </th>
              <th scope="col" className="p-3 font-semibold">
                Maturity
              </th>
            </tr>
          </thead>
          <tbody>
            {growthCaps.map((cap) => (
              <tr key={cap.key} className="border-t">
                <th scope="row" className="p-3 font-mono text-xs font-medium">
                  {cap.key}
                </th>
                <td className="p-3">{cap.purposeDomain}</td>
                <td className="p-3 font-mono text-xs">{cap.authorityCeiling}</td>
                <td className="p-3">
                  <span className="font-mono text-xs">{cap.featureFlag}</span>
                  :{" "}
                  {process.env[cap.featureFlag] === "true" ? "on" : "off"}
                </td>
                <td className="p-3">
                  {cap.maturity} / {cap.productionClaimStatus}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <nav aria-label="Related admin surfaces" className="flex flex-wrap gap-3 text-sm">
        <Link
          className="underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
          href="/dashboard/admin/agents"
        >
          Compat runtime dashboard
        </Link>
        <Link
          className="underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
          href="/dashboard/admin/growth"
        >
          Growth domain ops
        </Link>
        <Link
          className="underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
          href="/admin/convergence/agent-preflight"
        >
          Convergence preflight
        </Link>
        <Link
          className="underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
          href="/admin/ops/agent-runs"
        >
          Agent runs
        </Link>
      </nav>
    </section>
  );
}

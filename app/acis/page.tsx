import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getCurrentUser } from "@/lib/auth/current-user";
import {
  isAcisPilotEnabled,
  mayViewAcisPilot,
} from "@/lib/security/acis-pilot-policy";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata: Metadata = {
  title: "ACIS security operations — restricted pilot",
  robots: { index: false, follow: false },
};

const modules = [
  { name: "Surfacer", purpose: "Approved threat intelligence and evidence review", state: "Proposed live adapter" },
  { name: "Sentinel", purpose: "Managed-resource defensive response", state: "Simulation design only" },
  { name: "AgentShield", purpose: "Agent permissions, governance and assurance", state: "Local reference implementation" },
  { name: "Daybreak", purpose: "Revision-bound vulnerability assurance", state: "Synthetic journal only" },
  { name: "Disruption Interface", purpose: "Reviewed containment and recovery proposals", state: "Live actions disabled" },
  { name: "NetLab", purpose: "Isolated synthetic security exercises", state: "Simulation design only" },
  { name: "Sovereign Ethical Guardian", purpose: "Authority, privacy and ethical review", state: "Production review required" },
  { name: "Participant Continuity Guardian", purpose: "Protect essential care, transport and communication", state: "Production review required" },
] as const;

const exercise = [
  { label: "Allowed", value: 2 },
  { label: "Denied", value: 6 },
  { label: "Held", value: 1 },
  { label: "Review alerts", value: 2 },
  { label: "Learning proposals", value: 3 },
  { label: "Policies activated", value: 0 },
] as const;

export default async function AcisPage() {
  const flag = process.env.MAPABLE_ACIS_PILOT_ENABLED;
  if (!isAcisPilotEnabled(flag)) notFound();

  // Use the existing trusted server session; never trust request-supplied identity.
  const actor = await getCurrentUser().catch(() => null);
  if (!mayViewAcisPilot({
    flag,
    operatorIds: process.env.MAPABLE_ACIS_PILOT_OPERATOR_IDS,
    actor,
  })) notFound();

  return (
    <main id="acis-main" className="mx-auto max-w-6xl space-y-8 px-4 py-8">
      <header className="space-y-3">
        <p className="text-sm font-semibold">Restricted, read-only pilot</p>
        <h1 className="font-heading text-3xl font-bold">ACIS Security Operations Centre</h1>
        <p>Adaptive Cyber Immune System for MapAble.</p>
        <p className="rounded-lg border p-4 font-semibold">
          Synthetic exercise evidence only. Live scans, agent execution,
          automated containment, policy installation and external disruption
          are disabled. This page does not establish production security readiness.
        </p>
      </header>
      <nav aria-label="ACIS sections" className="flex flex-wrap gap-2">
        <a className="inline-flex min-h-11 items-center rounded-md border px-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4" href="#exercise">Exercise evidence</a>
        <a className="inline-flex min-h-11 items-center rounded-md border px-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4" href="#modules">Subsystems</a>
        <a className="inline-flex min-h-11 items-center rounded-md border px-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4" href="#release">Release gates</a>
      </nav>
      <section id="exercise" aria-labelledby="exercise-heading" className="space-y-3">
        <h2 id="exercise-heading" className="font-heading text-2xl font-bold">Local exercise evidence</h2>
        <p>AgentShield v0.3, exercise AS-EXERCISE-005-009, 14 December 2026.
          Previously recorded synthetic broker results, not live events or attack counts.
          The offline reference suite passed 129 tests; hosted assurance remains unverified.</p>
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {exercise.map((metric) => (
            <div key={metric.label} className="rounded-lg border p-4">
              <dt>{metric.label}</dt>
              <dd className="mt-1 text-3xl font-bold">{metric.value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section id="modules" aria-labelledby="modules-heading" className="space-y-3">
        <h2 id="modules-heading" className="font-heading text-2xl font-bold">ACIS subsystems</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {modules.map((module) => (
            <section key={module.name} className="space-y-2 rounded-lg border p-4">
              <h3 className="text-lg font-semibold">{module.name}</h3>
              <p>{module.purpose}</p>
              <p className="text-sm font-semibold">Status: {module.state}</p>
            </section>
          ))}
        </div>
      </section>
      <section id="release" aria-labelledby="release-heading" className="space-y-3 rounded-lg border p-4">
        <h2 id="release-heading" className="font-heading text-2xl font-bold">Production release gates</h2>
        <p>Live posture: unknown. No production telemetry or participant data is retrieved by this route.</p>
        <ul className="list-disc space-y-2 pl-6">
          <li>Verified MapAble and AD.iD identity, tenant scope and reviewer permissions.</li>
          <li>Hosted PostgreSQL isolation, transactions, retention, audit and recovery tests.</li>
          <li>Authorised Daybreak evidence and revision-bound regression checks.</li>
          <li>Bounded OpenAI and MCP integrations with deterministic tool authorisation.</li>
          <li>Protected preview, accessible authentication and independent accessibility review.</li>
          <li>Independent security and continuity review before real defensive responses.</li>
        </ul>
        <p>Essential disability services remain independent of this pilot. Disable the feature gate
          to withdraw the route without changing baseline security or participant access.</p>
      </section>
    </main>
  );
}

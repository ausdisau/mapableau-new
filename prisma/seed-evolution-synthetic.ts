/**
 * Seed synthetic Search friction telemetry for Evolution v0.1 lab use.
 *
 * Usage:
 *   MAPABLE_EVOLUTION_ENABLED=true MAPABLE_EVOLUTION_SYNTHETIC_ALLOWED=true \
 *     pnpm tsx prisma/seed-evolution-synthetic.ts
 */

import { ingestEvolutionTelemetry } from "../lib/evolution/telemetry/ingest";
import { ensureEvolutionControlState } from "../lib/evolution/jobs/control-state";

async function main() {
  process.env.MAPABLE_EVOLUTION_ENABLED ??= "true";
  process.env.MAPABLE_EVOLUTION_SYNTHETIC_ALLOWED ??= "true";
  process.env.MAPABLE_EVOLUTION_TELEMETRY_LIVE ??= "false";

  await ensureEvolutionControlState();

  const deploymentId = "synthetic-seed-v0.1";
  const appVersion = "1.0.1";
  const now = Date.now();

  const scenarios = [
    {
      routeTemplate: "/api/search/interpret",
      interactionCategory: "workflow" as const,
      workflowOutcome: "failed" as const,
      errorCategory: "server_error" as const,
      errorCode: "INTERPRET_TIMEOUT",
      performanceMs: 4200,
      count: 12,
    },
    {
      routeTemplate: "/api/search/autocomplete",
      interactionCategory: "error" as const,
      errorCategory: "empty_result" as const,
      errorCode: "NO_SUGGESTIONS",
      count: 8,
    },
    {
      routeTemplate: "/api/search/providers",
      interactionCategory: "workflow" as const,
      workflowOutcome: "completed" as const,
      performanceMs: 320,
      count: 20,
    },
    {
      routeTemplate: "/search",
      interactionCategory: "a11y_feedback" as const,
      a11yFeedbackCode: "keyboard_trap_reported",
      count: 6,
    },
  ];

  let created = 0;
  for (const scenario of scenarios) {
    for (let i = 0; i < scenario.count; i += 1) {
      const result = await ingestEvolutionTelemetry({
        module: "search",
        routeTemplate: scenario.routeTemplate,
        interactionCategory: scenario.interactionCategory,
        errorCategory: scenario.errorCategory,
        errorCode: scenario.errorCode,
        performanceMs: scenario.performanceMs,
        workflowOutcome: scenario.workflowOutcome,
        a11yFeedbackCode: scenario.a11yFeedbackCode,
        appVersion,
        deploymentId,
        tenantKey: "default",
        purpose: "experience_analytics",
        consentPresent: false,
        source: "synthetic",
        occurredAt: new Date(now - i * 60_000),
        payload: { syntheticScenario: scenario.routeTemplate },
      });
      if (result.ok) created += 1;
      else {
        console.error("Ingest failed", result.error);
        process.exitCode = 1;
        return;
      }
    }
  }

  console.log(`Seeded ${created} synthetic Evolution telemetry events.`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

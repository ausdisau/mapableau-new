import { z } from "zod";

/** Allowed MapAble modules for Evolution v0.1 — Search only. */
export const EVOLUTION_ALLOWED_MODULES = ["search"] as const;

export const EVOLUTION_INTERACTION_CATEGORIES = [
  "view",
  "input",
  "submit",
  "navigate",
  "error",
  "performance",
  "workflow",
  "a11y_feedback",
] as const;

export const EVOLUTION_ERROR_CATEGORIES = [
  "client_validation",
  "server_error",
  "timeout",
  "unavailable",
  "empty_result",
  "unexpected",
] as const;

export const EVOLUTION_WORKFLOW_OUTCOMES = [
  "completed",
  "abandoned",
  "failed",
] as const;

/** Forbidden payload keys — rejected at ingest, never stored. */
export const EVOLUTION_FORBIDDEN_PAYLOAD_KEYS = [
  "keystroke",
  "keystrokes",
  "rawInput",
  "raw_input",
  "password",
  "health",
  "diagnosis",
  "medical",
  "conversation",
  "chatTranscript",
  "chat_transcript",
  "payment",
  "cardNumber",
  "card_number",
  "cvv",
  "iban",
  "preciseLocation",
  "precise_location",
  "lat",
  "lng",
  "latitude",
  "longitude",
  "gps",
  "email",
  "phone",
  "fullName",
  "full_name",
  "ndisNumber",
  "ndis_number",
  "participantId",
  "participant_id",
  "dateOfBirth",
  "date_of_birth",
] as const;

const ForbiddenKeySchema = z.string().refine(
  (key) =>
    !EVOLUTION_FORBIDDEN_PAYLOAD_KEYS.some(
      (forbidden) => key.toLowerCase() === forbidden.toLowerCase(),
    ),
  { message: "Forbidden telemetry payload key" },
);

export const EvolutionTelemetryEventSchema = z.object({
  module: z.enum(EVOLUTION_ALLOWED_MODULES),
  routeTemplate: z
    .string()
    .min(1)
    .max(256)
    .regex(/^\/[a-zA-Z0-9_\-./[\]:]*$/, "Must be a route template, not a raw URL with PII"),
  interactionCategory: z.enum(EVOLUTION_INTERACTION_CATEGORIES),
  errorCategory: z.enum(EVOLUTION_ERROR_CATEGORIES).optional(),
  errorCode: z.string().max(64).optional(),
  performanceMs: z.number().int().min(0).max(600_000).optional(),
  workflowOutcome: z.enum(EVOLUTION_WORKFLOW_OUTCOMES).optional(),
  /** Voluntary accessibility feedback codes only — not free-text narratives with PII. */
  a11yFeedbackCode: z.string().max(64).optional(),
  appVersion: z.string().min(1).max(64),
  deploymentId: z.string().min(1).max(128),
  organisationId: z.string().max(64).optional(),
  tenantKey: z.string().min(1).max(64).default("default"),
  purpose: z.literal("experience_analytics").default("experience_analytics"),
  consentPresent: z.boolean(),
  source: z.enum(["synthetic", "live"]).default("synthetic"),
  occurredAt: z.coerce.date(),
  payload: z
    .record(ForbiddenKeySchema, z.union([z.string(), z.number(), z.boolean(), z.null()]))
    .default({}),
});

export type EvolutionTelemetryEventInput = z.infer<
  typeof EvolutionTelemetryEventSchema
>;

export function assertNoForbiddenPayloadKeys(
  payload: Record<string, unknown>,
): string[] {
  const hits: string[] = [];
  for (const key of Object.keys(payload)) {
    if (
      EVOLUTION_FORBIDDEN_PAYLOAD_KEYS.some(
        (forbidden) => key.toLowerCase() === forbidden.toLowerCase(),
      )
    ) {
      hits.push(key);
    }
  }
  return hits;
}

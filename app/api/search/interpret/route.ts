import { checkIpRateLimit, getClientIp } from "@/lib/api/ip-rate-limit";
import { isEvolutionTelemetryLiveAllowed } from "@/lib/config/evolution";
import { emitSearchEvolutionTelemetry } from "@/lib/evolution/telemetry/search-emitter";
import { interpretSearchQuery } from "@/lib/search/interpreter";
import { searchInterpretRequestSchema } from "@/lib/search/interpreter/validation";
import {
  SEARCH_INTERPRET_OPERATIONS,
  searchInterpretJsonError,
  searchInterpretJsonOk,
} from "@/lib/search/search-interpret-api-contract";

const OPERATION = SEARCH_INTERPRET_OPERATIONS.interpretQuery;

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 30;

function emitInterpretTelemetry(input: {
  outcome: "completed" | "failed";
  performanceMs: number;
  errorCode?: string;
}) {
  // Live collection only — default off until privacy review authorises it.
  if (!isEvolutionTelemetryLiveAllowed()) return;
  void emitSearchEvolutionTelemetry({
    routeTemplate: "/api/search/interpret",
    interactionCategory: input.outcome === "failed" ? "error" : "workflow",
    workflowOutcome: input.outcome,
    errorCategory: input.outcome === "failed" ? "server_error" : undefined,
    errorCode: input.errorCode,
    performanceMs: input.performanceMs,
    // Consent must be established by a future consent-aware client bridge.
    consentPresent: false,
  });
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const started = Date.now();

  if (!checkIpRateLimit(`search-interpret:${ip}`, {
    windowMs: RATE_LIMIT_WINDOW_MS,
    max: RATE_LIMIT_MAX,
  })) {
    return searchInterpretJsonError(OPERATION, 429, {
      error: "Too many requests. Please wait a moment.",
      code: "RATE_LIMITED",
      retryable: true,
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return searchInterpretJsonError(OPERATION, 400, {
      error: "Invalid JSON body",
      code: "SEARCH_INTERPRET_VALIDATION_ERROR",
      retryable: false,
    });
  }

  const parsed = searchInterpretRequestSchema.safeParse(body);
  if (!parsed.success) {
    return searchInterpretJsonError(OPERATION, 400, {
      error: "Invalid request",
      code: "SEARCH_INTERPRET_VALIDATION_ERROR",
      details: parsed.error.flatten(),
      retryable: false,
    });
  }

  try {
    const interpretation = await interpretSearchQuery(parsed.data.query);
    emitInterpretTelemetry({
      outcome: "completed",
      performanceMs: Date.now() - started,
    });
    return searchInterpretJsonOk(OPERATION, interpretation);
  } catch (err) {
    console.error("[search-interpret]", err);
    emitInterpretTelemetry({
      outcome: "failed",
      performanceMs: Date.now() - started,
      errorCode: "SEARCH_INTERPRET_UPSTREAM_ERROR",
    });
    return searchInterpretJsonError(OPERATION, 502, {
      error: "Could not interpret the search query.",
      code: "SEARCH_INTERPRET_UPSTREAM_ERROR",
      retryable: true,
    });
  }
}

import { randomUUID } from "node:crypto";

import { z } from "zod";

import { getCareMatchingConfig } from "@/lib/config/care-matching";

import { careMatchRequestSchema, planCareMatch, type CareMatchResult } from "./engine";
import { loadWorkerCandidates, readHiddenOrganisationIds } from "./repository";
import {
  SYNTHETIC_HIDDEN_ORGANISATION_IDS,
  SYNTHETIC_PARTICIPANT_ID,
  syntheticCandidates,
} from "./synthetic";
import { buildOccurrences } from "./time";

export const CARE_HISTORY_CONSENT_SCOPE = "care.summary";

export const careMatchApiRequestSchema = careMatchRequestSchema.extend({
  /** Pass back the seed from a previous result to keep the same rotation while editing. */
  seed: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{8,64}$/)
    .optional(),
});

export type CareMatchApiRequest = z.infer<typeof careMatchApiRequestSchema>;

export type CareMatchRun = {
  result: CareMatchResult;
  dataSource: "synthetic" | "live";
  participantId: string;
};

export async function runCareMatch(params: {
  userId: string;
  request: CareMatchApiRequest;
}): Promise<CareMatchRun> {
  const config = getCareMatchingConfig();
  const seed = params.request.seed ?? randomUUID();

  if (!config.liveData) {
    return {
      dataSource: "synthetic",
      participantId: SYNTHETIC_PARTICIPANT_ID,
      result: planCareMatch({
        request: params.request,
        candidates: syntheticCandidates(),
        hiddenOrganisationIds: SYNTHETIC_HIDDEN_ORGANISATION_IDS,
        seed,
      }),
    };
  }

  const schedule = params.request.schedule;
  const occurrences = schedule
    ? buildOccurrences({
        startAt: schedule.startAt,
        durationMinutes: schedule.durationMinutes,
        recurrence: schedule.recurrence ?? null,
      })
    : [];
  const includeCareHistory = params.request.consentScopes.includes(CARE_HISTORY_CONSENT_SCOPE);

  // Hidden providers are always honoured: the filter only ever reduces exposure.
  const [hiddenOrganisationIds, candidates] = await Promise.all([
    readHiddenOrganisationIds(params.userId),
    loadWorkerCandidates({
      participantId: params.userId,
      region: params.request.region ?? null,
      regionEssential: params.request.regionPriority === "essential",
      occurrences,
      includeCareHistory,
    }),
  ]);

  return {
    dataSource: "live",
    participantId: params.userId,
    result: planCareMatch({
      request: params.request,
      candidates,
      hiddenOrganisationIds,
      seed,
    }),
  };
}

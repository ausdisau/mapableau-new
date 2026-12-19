import { z } from "zod";

import type {
  CareRequirement,
  RequirementKind,
  RequirementPriority,
} from "./types";

export const PARTICIPANT_REQUIREMENT_KINDS = [
  "support_type",
  "communication_method",
  "language",
  "access_skill",
  "credential",
  "familiar_worker",
] as const satisfies readonly RequirementKind[];

export const careRequirementInputSchema = z.object({
  kind: z.enum(PARTICIPANT_REQUIREMENT_KINDS),
  value: z.string().trim().min(1).max(160),
  priority: z.enum(["essential", "preferred"]).default("essential"),
  requireVerified: z.boolean().default(false),
});

export type CareRequirementInput = z.infer<typeof careRequirementInputSchema>;

/**
 * Plain synonym groups so "AAC" matches "augmentative and alternative communication".
 * Kept small and visible on purpose: matching must be explainable, not clever.
 */
const SYNONYM_GROUPS: string[][] = [
  ["aac", "augmentative and alternative communication", "communication device", "speech generating device"],
  ["auslan", "australian sign language"],
  ["key word sign", "makaton", "key word signing"],
  ["easy read", "easy english"],
  ["power wheelchair", "powerchair", "electric wheelchair"],
  ["hoist transfer", "hoist", "manual handling hoist"],
  ["peg feeding", "enteral feeding", "peg"],
  ["personal care", "self care assistance"],
  ["community access", "community participation", "social and community participation"],
];

export function normaliseTerm(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function canonical(value: string): string {
  const term = normaliseTerm(value);
  for (const group of SYNONYM_GROUPS) {
    if (group.some((item) => item === term)) return group[0];
  }
  return term;
}

/**
 * True when `offered` satisfies `requested`. Exact canonical match, or the
 * requested phrase appears as whole words inside the offered phrase
 * ("aac" matches "aac proloquo2go trained"). Never matches on a negated label.
 */
export function termsMatch(requested: string, offered: string): boolean {
  const offeredNorm = normaliseTerm(offered);
  if (/^(no|not|without)\b/.test(offeredNorm)) return false;
  const want = canonical(requested);
  const have = canonical(offered);
  if (want === have) return true;
  const padded = ` ${offeredNorm} `;
  const variants = SYNONYM_GROUPS.find((group) => group[0] === want) ?? [want];
  return variants.some((variant) => padded.includes(` ${variant} `));
}

const KIND_LABEL: Record<RequirementKind, string> = {
  support_type: "Support",
  communication_method: "Communicates using",
  language: "Speaks",
  access_skill: "Skilled in",
  credential: "Holds",
  region: "Works in",
  worker_screening: "NDIS Worker Screening",
  high_intensity: "High-intensity support competency",
  familiar_worker: "Someone I already know",
  time: "Available at the time I asked",
};

function requirementId(kind: RequirementKind, value: string, index: number): string {
  return `${kind}:${normaliseTerm(value).replace(/ /g, "-") || "any"}:${index}`;
}

export function buildRequirements(params: {
  requirements: CareRequirementInput[];
  region: string | null;
  regionPriority?: RequirementPriority;
  highIntensitySupportRequested: boolean;
  hasSchedule: boolean;
  timePriority?: RequirementPriority;
}): CareRequirement[] {
  const out: CareRequirement[] = [];

  // Platform rule: current NDIS Worker Screening is always essential and verified.
  out.push({
    id: "worker_screening:current:0",
    kind: "worker_screening",
    value: "verified",
    label: "Current NDIS Worker Screening (verified)",
    priority: "essential",
    requireVerified: true,
    source: "platform_rule",
    locked: true,
  });

  if (params.highIntensitySupportRequested) {
    out.push({
      id: "high_intensity:verified:0",
      kind: "high_intensity",
      value: "verified",
      label: "Verified high-intensity support competency",
      priority: "essential",
      requireVerified: true,
      source: "platform_rule",
      locked: true,
    });
  }

  if (params.region) {
    out.push({
      id: requirementId("region", params.region, 0),
      kind: "region",
      value: params.region,
      label: `${KIND_LABEL.region} ${params.region}`,
      priority: params.regionPriority ?? "essential",
      requireVerified: false,
      source: "participant_input",
      locked: false,
    });
  }

  if (params.hasSchedule) {
    out.push({
      id: "time:requested:0",
      kind: "time",
      value: "requested",
      label: KIND_LABEL.time,
      priority: params.timePriority ?? "essential",
      requireVerified: false,
      source: "participant_input",
      locked: false,
    });
  }

  const seen = new Set<string>();
  params.requirements.forEach((input, index) => {
    const key = `${input.kind}:${canonical(input.value)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      id: requirementId(input.kind, input.value, index + 1),
      kind: input.kind,
      value: input.value,
      label:
        input.kind === "familiar_worker"
          ? KIND_LABEL.familiar_worker
          : `${KIND_LABEL[input.kind]} ${input.value}`,
      priority: input.priority,
      requireVerified: input.requireVerified,
      source: "participant_input",
      locked: false,
    });
  });

  return out;
}

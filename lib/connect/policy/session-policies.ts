import type {
  ConnectParticipantRole,
  ConnectPolicyKind,
  ConnectTurnTakingConfig,
} from "@/lib/connect/types";

export type ConnectSessionPolicy = Readonly<{
  kind: ConnectPolicyKind;
  /** Authority domain passed to evaluateAuthorityDecision. */
  authorityDomain: "clinical" | "care" | "community";
  /** Consent scope required for session join / share (existing ConsentScope). */
  consentScope: "care.accessibility_share";
  /** Who may admit waiting participants. */
  admitRoles: readonly ConnectParticipantRole[];
  /** Who may terminate the room for everyone. */
  terminateRoles: readonly ConnectParticipantRole[];
  /** Roles allowed in this policy pack (sandbox stays 1:1; interpreter listed for future). */
  allowedRoles: readonly ConnectParticipantRole[];
  /** Interpreter allowed in this policy (UI may stub; sandbox remains 1:1). */
  interpreterAllowed: boolean;
  defaultTurnTaking: ConnectTurnTakingConfig;
  recordingAllowed: false;
  transcriptionAllowed: false;
  aiProcessingAllowed: false;
  /** Human-readable notice shown in waiting room. */
  policyNotice: string;
}>;

const SHARED_REPAIR_PROMPTS = [
  "Can you say that another way?",
  "Would you like more time to respond?",
  "I did not catch that — please use text or AAC if that helps.",
] as const;

export const CLINICAL_SESSION_POLICY: ConnectSessionPolicy = {
  kind: "clinical",
  authorityDomain: "clinical",
  consentScope: "care.accessibility_share",
  admitRoles: ["practitioner"],
  terminateRoles: ["practitioner", "participant"],
  allowedRoles: [
    "participant",
    "practitioner",
    "interpreter",
    "authorised_supporter",
  ],
  interpreterAllowed: true,
  defaultTurnTaking: {
    turnSeconds: 90,
    responseSeconds: 180,
    repairPrompts: SHARED_REPAIR_PROMPTS,
  },
  recordingAllowed: false,
  transcriptionAllowed: false,
  aiProcessingAllowed: false,
  policyNotice:
    "Clinical consultation policy — recording, AI transcription, and external AI processing are disabled. Not for live patient care in v0.1 sandbox.",
};

export const TELECARE_SESSION_POLICY: ConnectSessionPolicy = {
  kind: "telecare",
  authorityDomain: "care",
  consentScope: "care.accessibility_share",
  admitRoles: ["practitioner", "support_worker"],
  terminateRoles: ["practitioner", "support_worker", "participant"],
  allowedRoles: [
    "participant",
    "practitioner",
    "support_worker",
    "authorised_supporter",
    "interpreter",
  ],
  interpreterAllowed: true,
  defaultTurnTaking: {
    turnSeconds: 120,
    responseSeconds: 240,
    repairPrompts: SHARED_REPAIR_PROMPTS,
  },
  recordingAllowed: false,
  transcriptionAllowed: false,
  aiProcessingAllowed: false,
  policyNotice:
    "Telecare policy — coordination and check-in only. Recording and AI processing remain off.",
};

export const COMMUNITY_SESSION_POLICY: ConnectSessionPolicy = {
  kind: "community",
  authorityDomain: "community",
  consentScope: "care.accessibility_share",
  admitRoles: ["participant", "authorised_supporter", "support_worker"],
  terminateRoles: ["participant", "authorised_supporter", "support_worker"],
  allowedRoles: [
    "participant",
    "support_worker",
    "authorised_supporter",
    "interpreter",
  ],
  interpreterAllowed: true,
  defaultTurnTaking: {
    turnSeconds: 150,
    responseSeconds: 300,
    repairPrompts: SHARED_REPAIR_PROMPTS,
  },
  recordingAllowed: false,
  transcriptionAllowed: false,
  aiProcessingAllowed: false,
  policyNotice:
    "Community session policy — peer and support conversations. No clinical records. Recording and AI processing remain off.",
};

const POLICIES: Record<ConnectPolicyKind, ConnectSessionPolicy> = {
  clinical: CLINICAL_SESSION_POLICY,
  telecare: TELECARE_SESSION_POLICY,
  community: COMMUNITY_SESSION_POLICY,
};

export function getSessionPolicy(kind: ConnectPolicyKind): ConnectSessionPolicy {
  return POLICIES[kind];
}

export function assertRoleAllowedInPolicy(
  kind: ConnectPolicyKind,
  role: ConnectParticipantRole,
): void {
  const policy = getSessionPolicy(kind);
  if (!policy.allowedRoles.includes(role)) {
    throw new Error(`Role ${role} is not allowed under ${kind} policy`);
  }
  if (role === "interpreter" && !policy.interpreterAllowed) {
    throw new Error(`Interpreter role is not allowed under ${kind} policy`);
  }
}

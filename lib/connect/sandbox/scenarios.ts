import type {
  ConnectParticipantRole,
  ConnectPolicyKind,
  ConnectTurnTakingConfig,
} from "@/lib/connect/types";

export type ConnectSandboxScenario = Readonly<{
  id: string;
  title: string;
  description: string;
  policyKind: ConnectPolicyKind;
  /** Synthetic display names — no live patients. */
  participantDisplayName: string;
  counterpartDisplayName: string;
  counterpartRole: ConnectParticipantRole;
  turnTaking: ConnectTurnTakingConfig;
  aacPhrases: readonly string[];
  /** Simulate low-bandwidth / text-first mode in the room UI. */
  lowBandwidth: boolean;
  /** Start with reconnect banner exercised after a forced drop. */
  simulateReconnect: boolean;
  notice: string;
}>;

export const CONNECT_SANDBOX_SCENARIOS: readonly ConnectSandboxScenario[] = [
  {
    id: "one-to-one-clinical-mock",
    title: "Synthetic clinical one-to-one",
    description:
      "Participant and practitioner consultation with standard turn-taking. Mock media plane (no LiveKit required).",
    policyKind: "clinical",
    participantDisplayName: "Alex Participant (synthetic)",
    counterpartDisplayName: "Dr Morgan (synthetic)",
    counterpartRole: "practitioner",
    turnTaking: {
      turnSeconds: 90,
      responseSeconds: 180,
      repairPrompts: [
        "Can you say that another way?",
        "Would you like more time to respond?",
      ],
    },
    aacPhrases: [
      "Yes",
      "No",
      "I need more time",
      "Please repeat that",
      "I prefer text",
    ],
    lowBandwidth: false,
    simulateReconnect: false,
    notice: "Synthetic only — no real clinical records or live patients.",
  },
  {
    id: "aac-extended-telecare",
    title: "AAC + extended response times (telecare)",
    description:
      "Support-worker check-in with AAC quick phrases, longer response windows, and communication repair prompts.",
    policyKind: "telecare",
    participantDisplayName: "Sam Participant (synthetic)",
    counterpartDisplayName: "Jordan Support Worker (synthetic)",
    counterpartRole: "support_worker",
    turnTaking: {
      turnSeconds: 180,
      responseSeconds: 360,
      repairPrompts: [
        "Would you like to use an AAC phrase?",
        "I can wait — take the time you need.",
        "Can you say that another way?",
      ],
    },
    aacPhrases: [
      "Hello",
      "I am okay",
      "I need help",
      "Break please",
      "That is too fast",
      "Use plain language",
    ],
    lowBandwidth: false,
    simulateReconnect: false,
    notice: "Synthetic AAC telecare scenario — non-AI fallback available.",
  },
  {
    id: "low-bandwidth-reconnect",
    title: "Low bandwidth + accessible reconnection",
    description:
      "Community session forced into text-first / low-bandwidth mode with a reconnection exercise.",
    policyKind: "community",
    participantDisplayName: "Riley Participant (synthetic)",
    counterpartDisplayName: "Casey Supporter (synthetic)",
    counterpartRole: "authorised_supporter",
    turnTaking: {
      turnSeconds: 120,
      responseSeconds: 240,
      repairPrompts: [
        "Connection was unstable — we can continue in text.",
        "Can you say that another way?",
      ],
    },
    aacPhrases: ["Still here", "Please wait", "Text only please", "Reconnected"],
    lowBandwidth: true,
    simulateReconnect: true,
    notice: "Synthetic community scenario for connection-failure practice.",
  },
] as const;

export function getSandboxScenario(
  id: string,
): ConnectSandboxScenario | undefined {
  return CONNECT_SANDBOX_SCENARIOS.find((s) => s.id === id);
}

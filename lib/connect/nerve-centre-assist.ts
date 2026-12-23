import { isAgenticNerveCentreEnabled } from "@/lib/config/agentic-nerve-centre";
import type { ConnectTurnTakingConfig } from "@/lib/connect/types";

export type ConnectAccessibilityAssistProposal = Readonly<{
  kind: "turn_taking_hint" | "aac_phrase_hint" | "repair_prompt";
  message: string;
  /** Always false — humans must accept; never auto-applied clinically. */
  autonomous: false;
  source: "agentic_nerve_centre" | "local_rules";
}>;

/**
 * Optional authorised accessibility / coordination assist.
 * When Nerve Centre is OFF, returns deterministic local-rule hints only.
 * Never enables recording, surveillance, clinical workflows, or device control.
 */
export function proposeAccessibilityAssist(input: {
  turnTaking: ConnectTurnTakingConfig;
  secondsSinceLastResponse: number;
  aacPhrases: readonly string[];
}): ConnectAccessibilityAssistProposal[] {
  const proposals: ConnectAccessibilityAssistProposal[] = [];
  const nerveEnabled = isAgenticNerveCentreEnabled();
  const source = nerveEnabled ? "agentic_nerve_centre" : "local_rules";

  if (input.secondsSinceLastResponse >= input.turnTaking.responseSeconds) {
    const prompt =
      input.turnTaking.repairPrompts[0] ??
      "Would you like more time, or to use text / AAC?";
    proposals.push({
      kind: "repair_prompt",
      message: prompt,
      autonomous: false,
      source,
    });
  } else if (input.secondsSinceLastResponse >= input.turnTaking.turnSeconds) {
    proposals.push({
      kind: "turn_taking_hint",
      message:
        "It may be helpful to pause so the other person can respond. You can extend the timer.",
      autonomous: false,
      source,
    });
  }

  if (input.aacPhrases.length > 0 && input.secondsSinceLastResponse > 30) {
    proposals.push({
      kind: "aac_phrase_hint",
      message: `AAC phrases are available (for example: “${input.aacPhrases[0]}”).`,
      autonomous: false,
      source,
    });
  }

  return proposals;
}

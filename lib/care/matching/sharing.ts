import { z } from "zod";

/**
 * Fields a person may choose to share with a worker before a shift.
 * Nothing is shared by default except what the person ticks; health details
 * are never in this list — they go through a separate, human-reviewed path.
 */
export const SHAREABLE_FIELDS = {
  preferred_name: {
    label: "Your preferred name",
    defaultOn: true,
  },
  communication_summary: {
    label: "How to communicate with you",
    defaultOn: true,
  },
  what_matters_today: {
    label: "What matters to you for this support",
    defaultOn: true,
  },
  access_requirements: {
    label: "Your access requirements for this support",
    defaultOn: false,
  },
  meeting_point: {
    label: "Where to meet you",
    defaultOn: false,
  },
  phone_number: {
    label: "Your phone number",
    defaultOn: false,
  },
} as const;

export type ShareableField = keyof typeof SHAREABLE_FIELDS;

export const shareableFieldSchema = z.enum(
  Object.keys(SHAREABLE_FIELDS) as [ShareableField, ...ShareableField[]],
);

export type SharingCard = {
  recipient: { workerProfileId: string; displayName: string; organisationName: string };
  purpose: string;
  fields: Array<{ key: ShareableField; label: string }>;
  notShared: Array<{ key: ShareableField; label: string }>;
  /** The brief expires when the shift ends. */
  expiresAt: string;
  /** The exact purpose a consent receipt must be written for before anything is sent. */
  consentPurpose: string;
  notices: string[];
};

export function defaultSharedFields(): ShareableField[] {
  return (Object.keys(SHAREABLE_FIELDS) as ShareableField[]).filter(
    (key) => SHAREABLE_FIELDS[key].defaultOn,
  );
}

export function buildSharingCard(params: {
  recipient: SharingCard["recipient"];
  fields: ShareableField[];
  supportSummary: string;
  shiftEndAt: string;
}): SharingCard {
  const chosen = new Set(params.fields);
  const all = Object.keys(SHAREABLE_FIELDS) as ShareableField[];
  return {
    recipient: params.recipient,
    purpose: `Prepare ${params.recipient.displayName} to support you: ${params.supportSummary}`,
    fields: all
      .filter((key) => chosen.has(key))
      .map((key) => ({ key, label: SHAREABLE_FIELDS[key].label })),
    notShared: all
      .filter((key) => !chosen.has(key))
      .map((key) => ({ key, label: SHAREABLE_FIELDS[key].label })),
    expiresAt: params.shiftEndAt,
    consentPurpose: "care.shift_brief",
    notices: [
      "Only the items listed are shared, only with this worker, only for this support.",
      "The worker's access ends when the shift ends.",
      "You can change or withdraw this before the shift.",
    ],
  };
}

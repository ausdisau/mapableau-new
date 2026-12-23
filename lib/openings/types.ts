import { z } from "zod";

export const PLACE_TYPES = ["home", "work", "destination"] as const;
export type PlaceType = (typeof PLACE_TYPES)[number];

export const SERVICE_TYPES = [
  "community_support",
  "transport",
  "personal_care",
  "therapy",
] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const openingUpsertSchema = z.object({
  externalId: z.string().min(1).max(128),
  revision: z.number().int().positive(),
  serviceType: z.string().min(1).max(64),
  serviceAreaCode: z.string().min(1).max(64),
  servesAreas: z.array(z.string().min(1)).default([]),
  placeTypes: z.array(z.enum(PLACE_TYPES)).min(1),
  windowStart: z.string().datetime(),
  windowEnd: z.string().datetime(),
  timezone: z.string().default("Australia/Sydney"),
  totalCapacity: z.number().int().positive(),
  remainingCapacity: z.number().int().nonnegative().optional(),
  accessCapabilities: z.array(z.string()).default([]),
  priceCents: z.number().int().nonnegative().nullable().optional(),
  currency: z.string().default("AUD"),
  travelBufferBeforeMinutes: z.number().int().nonnegative().default(0),
  travelBufferAfterMinutes: z.number().int().nonnegative().default(0),
  travelTerms: z.string().max(2000).nullable().optional(),
  confirmationMode: z
    .enum(["confirmed", "requires_confirmation"])
    .default("confirmed"),
  lastConfirmedAt: z.string().datetime().nullable().optional(),
  expiresAt: z.string().datetime(),
});

export type OpeningUpsertInput = z.infer<typeof openingUpsertSchema>;

export const openingWithdrawSchema = z.object({
  externalId: z.string().min(1),
  revision: z.number().int().positive(),
});

export const discoverOpeningsSchema = z.object({
  serviceType: z.string().min(1),
  placeType: z.enum(PLACE_TYPES),
  suburb: z.string().min(1),
  crossDistrict: z.boolean().default(true),
  windowStart: z.string().datetime().optional(),
  windowEnd: z.string().datetime().optional(),
  travelBufferMinutes: z.number().int().nonnegative().optional(),
});

export const disclosureFieldSchema = z.object({
  accessibilitySummary: z.boolean().default(false),
  preferredName: z.boolean().default(true),
  contactPhone: z.boolean().default(false),
  placeLabel: z.boolean().default(true),
  supportNotes: z.boolean().default(false),
});

export const requestOpeningBookingSchema = z.object({
  openingId: z.string().min(1),
  placeType: z.enum(PLACE_TYPES),
  placeLabel: z.string().max(200).optional(),
  suburb: z.string().min(1),
  disclosure: disclosureFieldSchema,
  participantChoice: z.object({
    requestedWindowStart: z.string().datetime(),
    requestedWindowEnd: z.string().datetime(),
    accessCapabilities: z.array(z.string()).default([]),
    acceptedPriceCents: z.number().int().nonnegative().nullable().optional(),
  }),
});

export const partnerBookingResponseSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("accept"),
    externalReference: z.string().min(1),
    note: z.string().max(2000).optional(),
  }),
  z.object({
    action: z.literal("decline"),
    note: z.string().max(2000).optional(),
  }),
  z.object({
    action: z.literal("cancel"),
    reason: z.string().min(1).max(2000),
  }),
  z.object({
    action: z.literal("propose_change"),
    proposedWorkerExternalId: z.string().optional(),
    proposedWindowStart: z.string().datetime().optional(),
    proposedWindowEnd: z.string().datetime().optional(),
    proposedPriceCents: z.number().int().nonnegative().optional(),
    proposedAccessCapabilities: z.array(z.string()).optional(),
    note: z.string().max(2000).optional(),
  }),
]);

export type PartnerBookingResponse = z.infer<
  typeof partnerBookingResponseSchema
>;

export const NEXT_STEPS_AFTER_INTERRUPTION = [
  "search_again",
  "keep_shortlisted_provider",
  "ask_support_person",
] as const;

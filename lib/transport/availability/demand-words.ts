/** Demand bands and their words. No server imports, so pages can use them. */

export type TimeBand =
  | "early"
  | "morning"
  | "midday"
  | "afternoon"
  | "evening"
  | "night";
export type NeedBand = "wheelchair_vehicle" | "other";

export const TIME_BAND_WORDS: Record<TimeBand, string> = {
  early: "Early (5–8 am)",
  morning: "Morning (8–11 am)",
  midday: "Midday (11 am–2 pm)",
  afternoon: "Afternoon (2–5 pm)",
  evening: "Evening (5–9 pm)",
  night: "Night (9 pm–5 am)",
};

export const NEED_BAND_WORDS: Record<NeedBand, string> = {
  wheelchair_vehicle: "Wheelchair-accessible vehicle",
  other: "Other trips",
};

export function timeBandForHour(hour: number): TimeBand {
  if (hour >= 5 && hour < 8) return "early";
  if (hour >= 8 && hour < 11) return "morning";
  if (hour >= 11 && hour < 14) return "midday";
  if (hour >= 14 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 21) return "evening";
  return "night";
}

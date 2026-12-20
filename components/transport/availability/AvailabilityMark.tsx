/**
 * Availability marks: a gauge shape plus the word, never colour alone.
 *
 * The evidence ledger already uses diamonds (known), squares (met) and
 * circles (evidence). Availability gets its own family, a horizontal gauge,
 * so "Available" and "Said, not checked" read as two separate answers.
 */
import { cn } from "@/app/lib/utils";
import {
  AVAILABILITY_MEANINGS,
  AVAILABILITY_WORDS,
  type AvailabilityState,
} from "@/lib/transport/availability/availability-states";

const INK: Record<AvailabilityState, string> = {
  available: "text-primary",
  limited: "text-primary",
  occupied: "text-destructive",
  temporarily_unavailable: "text-destructive",
  out_of_service: "text-destructive",
  awaiting_verification: "text-muted-foreground",
  stale: "text-muted-foreground",
  unknown: "text-muted-foreground",
};

/** The gauge drawn in a 22 × 22 box, for use inside any SVG. */
export function AvailabilityGlyphShapes({
  state,
}: {
  state: AvailabilityState;
}) {
  const dashed = state === "stale" || state === "unknown";
  return (
    <>
      <rect
        x="2.5"
        y="6.5"
        width="17"
        height="9"
        rx="2.5"
        strokeDasharray={dashed ? "2.5 2" : undefined}
      />
      {state === "available" ? (
        <rect
          x="5"
          y="9"
          width="12"
          height="4"
          rx="1"
          fill="currentColor"
          stroke="none"
        />
      ) : null}
      {state === "limited" ? (
        <rect
          x="5"
          y="9"
          width="4"
          height="4"
          rx="1"
          fill="currentColor"
          stroke="none"
        />
      ) : null}
      {state === "occupied" ? <path d="M8 8.5 14 13.5M14 8.5 8 13.5" /> : null}
      {state === "temporarily_unavailable" ? <path d="M9 9v4M13 9v4" /> : null}
      {state === "out_of_service" ? <path d="M3 19 19 3" /> : null}
      {state === "awaiting_verification" ? (
        <>
          <circle cx="8.5" cy="11" r="0.9" fill="currentColor" />
          <circle cx="11" cy="11" r="0.9" fill="currentColor" />
          <circle cx="13.5" cy="11" r="0.9" fill="currentColor" />
        </>
      ) : null}
      {state === "stale" ? (
        <rect
          x="5"
          y="9"
          width="12"
          height="4"
          rx="1"
          fill="currentColor"
          fillOpacity={0.3}
          stroke="none"
        />
      ) : null}
    </>
  );
}

export function AvailabilityMark({
  state,
  className,
  showMeaning = false,
}: {
  state: AvailabilityState;
  className?: string;
  showMeaning?: boolean;
}) {
  return (
    <span className={cn("inline-flex min-h-6 items-center gap-2", className)}>
      <span className={INK[state]}>
        <svg
          viewBox="0 0 22 22"
          aria-hidden="true"
          focusable="false"
          className="care-ledger-mark"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <AvailabilityGlyphShapes state={state} />
        </svg>
      </span>
      <span className="text-sm font-bold text-foreground">
        {AVAILABILITY_WORDS[state]}
        {showMeaning ? (
          <span className="block font-normal text-muted-foreground">
            {AVAILABILITY_MEANINGS[state]}
          </span>
        ) : null}
      </span>
    </span>
  );
}

export const AVAILABILITY_INK = INK;

/**
 * Ledger marks: shape + word, never colour alone.
 *
 * Each question has its own shape family, so the three columns read apart
 * at a glance and in forced-colors mode:
 * - Known    → diamonds   (filled = known, hollow = not known)
 * - Met      → squares    (tick, cross, dashed = can't tell, dash = doesn't apply)
 * - Evidence → circles    (tick, half-filled, dashed, clock, slash) and a
 *                          triangle for conflicting evidence
 * The SVG is decorative; the word beside it carries the meaning.
 */
import type { ReactNode } from "react";

import { cn } from "@/app/lib/utils";

export type LedgerEvidence =
  | "confirmed"
  | "declared"
  | "unknown"
  | "conflict"
  | "stale"
  | "withdrawn";
export type LedgerMet = "yes" | "no" | "unknown" | "not_applicable";

export const KNOWN_WORDS = { true: "Known", false: "Not known" } as const;

export const MET_WORDS: Record<LedgerMet, string> = {
  yes: "Met",
  no: "Not met",
  unknown: "Can't tell yet",
  not_applicable: "Doesn't apply",
};

export const EVIDENCE_WORDS: Record<LedgerEvidence, string> = {
  confirmed: "Confirmed",
  declared: "Said, not checked",
  unknown: "No evidence",
  conflict: "Conflicting",
  stale: "Out of date",
  withdrawn: "Withdrawn",
};

/** Longer wording for the key and for assistive tech where space allows. */
export const EVIDENCE_MEANINGS: Record<LedgerEvidence, string> = {
  confirmed: "Checked against a record or a named person's check.",
  declared: "Someone told us, but nobody has checked it yet.",
  unknown: "We have nothing to go on.",
  conflict: "Two sources disagree. A person needs to look.",
  stale: "It was checked, but too long ago to rely on.",
  withdrawn: "Consent or the record was taken back.",
};

const INK = {
  strong: "text-primary",
  quiet: "text-muted-foreground",
  alert: "text-destructive",
  plain: "text-foreground",
} as const;

function Glyph({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 22 22"
      aria-hidden="true"
      focusable="false"
      className={cn("care-ledger-mark", className)}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

function Mark({
  glyph,
  word,
  ink,
  className,
}: {
  glyph: ReactNode;
  word: string;
  ink: string;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex min-h-6 items-center gap-2", className)}>
      <span className={ink}>{glyph}</span>
      <span className="text-sm font-bold text-foreground">{word}</span>
    </span>
  );
}

export function KnownMark({
  known,
  className,
}: {
  known: boolean;
  className?: string;
}) {
  return (
    <Mark
      className={className}
      ink={known ? INK.strong : INK.quiet}
      word={KNOWN_WORDS[String(known) as "true" | "false"]}
      glyph={
        <Glyph>
          <path
            d="M11 3.5 18.5 11 11 18.5 3.5 11Z"
            fill={known ? "currentColor" : "none"}
          />
        </Glyph>
      }
    />
  );
}

export function MetMark({
  met,
  className,
}: {
  met: LedgerMet;
  className?: string;
}) {
  const square = (dashed = false) => (
    <rect
      x="3.5"
      y="3.5"
      width="15"
      height="15"
      rx="3"
      strokeDasharray={dashed ? "3 2.5" : undefined}
    />
  );
  const glyphs: Record<LedgerMet, ReactNode> = {
    yes: (
      <Glyph>
        {square()}
        <path d="m7 11.3 2.8 2.7L15.2 8" strokeWidth={2.4} />
      </Glyph>
    ),
    no: (
      <Glyph>
        {square()}
        <path d="m8 8 6 6M14 8l-6 6" strokeWidth={2.4} />
      </Glyph>
    ),
    unknown: <Glyph>{square(true)}</Glyph>,
    not_applicable: (
      <Glyph>
        {square()}
        <path d="M7.5 11h7" />
      </Glyph>
    ),
  };
  const ink: Record<LedgerMet, string> = {
    yes: INK.strong,
    no: INK.alert,
    unknown: INK.quiet,
    not_applicable: INK.quiet,
  };
  return (
    <Mark
      className={className}
      ink={ink[met]}
      word={MET_WORDS[met]}
      glyph={glyphs[met]}
    />
  );
}

export function EvidenceMark({
  evidence,
  className,
}: {
  evidence: LedgerEvidence;
  className?: string;
}) {
  const glyphs: Record<LedgerEvidence, ReactNode> = {
    confirmed: (
      <Glyph>
        <circle cx="11" cy="11" r="7.5" strokeWidth={2.4} />
        <path d="m7.6 11.2 2.4 2.4 4.4-4.6" strokeWidth={2.4} />
      </Glyph>
    ),
    declared: (
      <Glyph>
        <circle cx="11" cy="11" r="7.5" />
        <path
          d="M11 3.5a7.5 7.5 0 0 0 0 15Z"
          fill="currentColor"
          stroke="none"
        />
      </Glyph>
    ),
    unknown: (
      <Glyph>
        <circle cx="11" cy="11" r="7.5" strokeDasharray="3 2.6" />
      </Glyph>
    ),
    stale: (
      <Glyph>
        <circle cx="11" cy="11" r="7.5" />
        <path d="M11 6.5V11l3 2" />
      </Glyph>
    ),
    conflict: (
      <Glyph>
        <path d="M11 3.2 19.2 17.8H2.8Z" />
        <path d="M11 9v4" strokeWidth={2.4} />
        <circle cx="11" cy="15.6" r="0.6" fill="currentColor" />
      </Glyph>
    ),
    withdrawn: (
      <Glyph>
        <circle cx="11" cy="11" r="7.5" />
        <path d="m5.8 16.2 10.4-10.4" />
      </Glyph>
    ),
  };
  const ink: Record<LedgerEvidence, string> = {
    confirmed: INK.strong,
    declared: INK.plain,
    unknown: INK.quiet,
    stale: INK.plain,
    conflict: INK.alert,
    withdrawn: INK.quiet,
  };
  return (
    <Mark
      className={className}
      ink={ink[evidence]}
      word={EVIDENCE_WORDS[evidence]}
      glyph={glyphs[evidence]}
    />
  );
}

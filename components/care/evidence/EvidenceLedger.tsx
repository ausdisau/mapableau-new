/**
 * The evidence ledger: one ruled row per fact, answering three questions —
 * do we know it, is it met, and what evidence backs it.
 *
 * Semantics: an ordered list of entries, each with its own heading and a
 * description list, so screen readers hear "Known: Known. Met: Not met …"
 * on every row. The column headings above the sheet are for sighted readers
 * only; the description terms carry the same words for everyone else.
 */
import type { CSSProperties } from "react";

import { cn } from "@/app/lib/utils";

import {
  EVIDENCE_MEANINGS,
  EVIDENCE_WORDS,
  EvidenceMark,
  KnownMark,
  MetMark,
  type LedgerEvidence,
  type LedgerMet,
} from "./EvidenceMarks";

export type LedgerEntry = {
  id: string;
  label: string;
  explanation: string;
  known: boolean;
  met: LedgerMet;
  evidence: LedgerEvidence;
  sources?: string[];
};

type HeadingLevel = 2 | 3 | 4 | 5;

const COLUMNS = "md:grid-cols-[minmax(0,1fr)_25rem]";
const MARK_COLUMNS =
  "grid grid-cols-1 gap-2 sm:grid-cols-3 md:grid-cols-[7.5rem_8rem_9.5rem]";

export function EvidenceLedger({
  entries,
  label,
  entryHeadingLevel = 4,
  className,
}: {
  entries: LedgerEntry[];
  /** Accessible name for the list, e.g. "What we checked". */
  label: string;
  entryHeadingLevel?: HeadingLevel;
  className?: string;
}) {
  const EntryHeading = `h${entryHeadingLevel}` as const;
  return (
    <div
      className={cn(
        "care-ledger-sheet care-ledger-readable overflow-hidden",
        className,
      )}
    >
      <div
        aria-hidden="true"
        className={cn(
          "hidden gap-x-6 pb-3 pl-12 pr-6 pt-5 text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground md:grid",
          COLUMNS,
        )}
      >
        <span>Item</span>
        <span className={MARK_COLUMNS}>
          <span>Known?</span>
          <span>Met?</span>
          <span>Evidence</span>
        </span>
      </div>
      <ol aria-label={label} className="m-0 list-none p-0">
        {entries.map((entry, index) => (
          <li
            key={entry.id}
            className={cn(
              "care-ledger-row grid gap-x-6 gap-y-3 py-5 pl-12 pr-6",
              COLUMNS,
            )}
            style={{ "--ledger-index": index } as CSSProperties}
          >
            <div className="min-w-0 space-y-1.5">
              <EntryHeading className="text-base font-bold leading-snug text-foreground">
                {entry.label}
              </EntryHeading>
              <p className="text-[0.9375rem] leading-relaxed text-foreground/85">
                {entry.explanation}
              </p>
              {entry.sources && entry.sources.length > 0 ? (
                <p className="break-words text-xs text-muted-foreground">
                  Sources: {entry.sources.join(", ")}
                </p>
              ) : null}
            </div>
            <dl className={cn(MARK_COLUMNS, "content-start")}>
              <div className="flex items-center gap-2 md:block">
                <dt className="w-20 shrink-0 text-xs font-bold uppercase tracking-wider text-muted-foreground md:sr-only">
                  Known?
                </dt>
                <dd>
                  <KnownMark known={entry.known} />
                </dd>
              </div>
              <div className="flex items-center gap-2 md:block">
                <dt className="w-20 shrink-0 text-xs font-bold uppercase tracking-wider text-muted-foreground md:sr-only">
                  Met?
                </dt>
                <dd>
                  <MetMark met={entry.met} />
                </dd>
              </div>
              <div className="flex items-center gap-2 md:block">
                <dt className="w-20 shrink-0 text-xs font-bold uppercase tracking-wider text-muted-foreground md:sr-only">
                  Evidence
                </dt>
                <dd>
                  <EvidenceMark evidence={entry.evidence} />
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** A plain-language key to the marks, folded away until asked for. */
export function EvidenceLedgerKey({ className }: { className?: string }) {
  const states = Object.keys(EVIDENCE_WORDS) as LedgerEvidence[];
  return (
    <details
      className={cn(
        "care-ledger-readable rounded-xl border border-border bg-card p-4",
        className,
      )}
    >
      <summary className="min-h-11 cursor-pointer content-center font-bold text-foreground marker:text-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/50">
        What the marks mean
      </summary>
      <div className="mt-4 grid gap-6 md:grid-cols-3">
        <div className="space-y-2">
          <p className="text-sm font-bold">Known? (diamonds)</p>
          <ul className="space-y-2">
            <li>
              <KnownMark known />
            </li>
            <li>
              <KnownMark known={false} />
            </li>
          </ul>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-bold">Met? (squares)</p>
          <ul className="space-y-2">
            {(["yes", "no", "unknown", "not_applicable"] as const).map(
              (met) => (
                <li key={met}>
                  <MetMark met={met} />
                </li>
              ),
            )}
          </ul>
          <p className="text-sm text-muted-foreground">
            &ldquo;Can&rsquo;t tell yet&rdquo; never counts as met.
          </p>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-bold">Evidence (circles)</p>
          <ul className="space-y-3">
            {states.map((state) => (
              <li key={state}>
                <EvidenceMark evidence={state} />
                <span className="block pl-8 text-sm text-muted-foreground">
                  {EVIDENCE_MEANINGS[state]}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </details>
  );
}

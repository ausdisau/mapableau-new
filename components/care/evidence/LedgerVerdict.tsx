/**
 * The verdict at the top of a ledger: a plain-language headline, a double-ruled
 * stamp that repeats it in one or two words, and the counts behind it.
 *
 * The headline is focusable (tabIndex -1) so a result can move focus to it.
 * The stamp is decorative: it repeats the headline, so assistive tech skips it.
 */
import { forwardRef } from "react";

import { cn } from "@/app/lib/utils";

export type VerdictTone = "ready" | "check" | "missing" | "blocked" | "person";

const STAMP_INK: Record<VerdictTone, string> = {
  ready: "text-primary",
  check: "text-foreground",
  missing: "text-muted-foreground",
  blocked: "text-destructive",
  person: "text-primary",
};

export type VerdictCount = { label: string; value: number };

export const LedgerVerdict = forwardRef<
  HTMLHeadingElement,
  {
    tone: VerdictTone;
    eyebrow: string;
    title: string;
    summary: string;
    stamp: string;
    counts?: VerdictCount[];
    headingLevel?: 2 | 3;
    className?: string;
  }
>(function LedgerVerdict(
  {
    tone,
    eyebrow,
    title,
    summary,
    stamp,
    counts = [],
    headingLevel = 3,
    className,
  },
  ref,
) {
  const Heading = `h${headingLevel}` as const;
  return (
    <div
      className={cn(
        "relative grid gap-6 rounded-[calc(var(--radius)+8px)] border border-border bg-card p-6 md:grid-cols-[minmax(0,1fr)_auto] md:p-8",
        className,
      )}
    >
      <div className="min-w-0 space-y-3">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
          {eyebrow}
        </p>
        <Heading
          ref={ref}
          tabIndex={-1}
          className="font-heading text-3xl font-bold leading-tight text-foreground focus:outline-none focus-visible:ring-4 focus-visible:ring-accent/60 md:text-4xl"
        >
          {title}
        </Heading>
        <p className="care-ledger-readable max-w-2xl text-lg leading-relaxed text-foreground/90">
          {summary}
        </p>
        {counts.length > 0 ? (
          <dl className="care-ledger-readable flex flex-wrap gap-x-8 gap-y-3 pt-2">
            {counts.map((count) => (
              <div
                key={count.label}
                className="flex flex-row-reverse items-baseline justify-end gap-2"
              >
                <dt className="text-sm font-bold text-muted-foreground">
                  {count.label}
                </dt>
                <dd className="font-heading text-3xl font-bold tabular-nums text-foreground">
                  {count.value}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
      <div aria-hidden="true" className="flex items-start md:justify-end">
        <span
          className={cn(
            "care-ledger-stamp inline-block -rotate-3 px-4 py-2 text-center font-heading text-xl font-black uppercase leading-tight tracking-[0.14em]",
            STAMP_INK[tone],
          )}
        >
          {stamp}
        </span>
      </div>
    </div>
  );
});

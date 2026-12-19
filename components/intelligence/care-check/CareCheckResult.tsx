import Link from "next/link";
import { forwardRef } from "react";

import {
  EvidenceLedger,
  EvidenceLedgerKey,
  type LedgerEntry,
} from "@/components/care/evidence/EvidenceLedger";
import { LedgerVerdict } from "@/components/care/evidence/LedgerVerdict";
import { Button } from "@/components/ui/button";

import { VERDICTS, figureLabel } from "./copy";
import type { CareCheckResult as Result } from "./types";

const SYDNEY_TIME = new Intl.DateTimeFormat("en-AU", {
  dateStyle: "full",
  timeStyle: "short",
  timeZone: "Australia/Sydney",
});

function when(iso: string | null, minutes: number | null): string {
  if (!iso) return "No time set yet";
  const start = SYDNEY_TIME.format(new Date(iso));
  return minutes ? `${start}, for ${minutes} minutes` : start;
}

type Level = 2 | 3;

/** Section headings sit one level below the verdict. */
function SectionHeading({
  level,
  id,
  children,
  className = "text-foreground",
}: {
  level: Level;
  id: string;
  children: string;
  className?: string;
}) {
  const Tag = `h${level + 1}` as "h3" | "h4";
  return (
    <Tag id={id} className={`font-heading text-xl font-bold ${className}`}>
      {children}
    </Tag>
  );
}

export const CareCheckResult = forwardRef<
  HTMLHeadingElement,
  { result: Result; headingLevel?: Level; idPrefix?: string }
>(function CareCheckResult(
  { result, headingLevel = 3, idPrefix = "care-check" },
  verdictRef,
) {
  const verdict = VERDICTS[result.readiness];
  const counts = [
    {
      label: "known and met",
      value: result.checks.filter((check) => check.status === "confirmed")
        .length,
    },
    {
      label: "need your eye",
      value: result.checks.filter((check) => check.status === "attention")
        .length,
    },
    {
      label: "not known yet",
      value: result.checks.filter((check) => check.status === "unknown").length,
    },
  ];
  const entries: LedgerEntry[] = result.checks.map((check) => ({
    id: check.id,
    label: check.label,
    explanation: check.explanation,
    known: check.ledger.known,
    met: check.ledger.met,
    evidence: check.ledger.evidence,
    sources: check.evidence,
  }));
  const brief = result.supportBrief;
  const workers = result.workerEvidence ?? [];
  const canLookForWorkers =
    result.readiness === "ready_for_participant_review" ||
    result.readiness === "participant_review_required";
  const sub = (name: string) => `${idPrefix}-${name}`;
  const entryLevel = Math.min(headingLevel + 2, 5) as 4 | 5;

  return (
    <div className="space-y-10">
      <LedgerVerdict
        ref={verdictRef}
        headingLevel={headingLevel}
        tone={verdict.tone}
        eyebrow="Your care check"
        title={verdict.title}
        summary={verdict.summary}
        stamp={verdict.stamp}
        counts={counts}
      />

      <section aria-labelledby={sub("request")} className="space-y-4">
        <SectionHeading level={headingLevel} id={sub("request")}>
          What you asked for
        </SectionHeading>
        <figure className="care-ledger-readable space-y-4 border-l-4 border-primary/40 pl-5">
          <blockquote className="text-xl leading-relaxed text-foreground">
            &ldquo;{brief.outcome}&rdquo;
          </blockquote>
          <figcaption className="text-sm text-muted-foreground">
            In your words. We never use them to pick a worker.
          </figcaption>
        </figure>
        <dl className="care-ledger-readable grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              When
            </dt>
            <dd className="mt-1 font-bold">
              {when(brief.desiredStartAt, brief.durationMinutes)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Where
            </dt>
            <dd className="mt-1 font-bold">
              {brief.region ?? "Region not confirmed"}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Support
            </dt>
            <dd className="mt-1 font-bold">
              {brief.supportTypes.join(", ") || "Not chosen yet"}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Kept as essential
            </dt>
            <dd className="mt-1">
              {result.hardRequirements.applied.length > 0 ? (
                <ul className="flex flex-wrap gap-2">
                  {result.hardRequirements.applied.map((item) => (
                    <li
                      key={item}
                      className="rounded-full border-2 border-foreground px-3 py-0.5 text-sm font-bold text-foreground"
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="font-bold">Nothing marked essential</span>
              )}
            </dd>
          </div>
        </dl>
      </section>

      {result.decisionsRequired.length > 0 ? (
        <section aria-labelledby={sub("decisions")} className="space-y-4">
          <SectionHeading level={headingLevel} id={sub("decisions")}>
            Only you can decide these
          </SectionHeading>
          <ol className="care-ledger-readable space-y-3 text-lg">
            {result.decisionsRequired.map((decision, index) => (
              <li key={decision} className="flex gap-4">
                <span
                  aria-hidden="true"
                  className="care-ledger-section-number w-8 shrink-0 text-2xl font-bold"
                >
                  {index + 1}
                </span>
                <span className="care-ledger-highlight font-bold text-foreground">
                  {decision}
                </span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <section aria-labelledby={sub("ledger")} className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <SectionHeading level={headingLevel} id={sub("ledger")}>
            What we checked
          </SectionHeading>
          <p className="care-ledger-readable text-sm text-muted-foreground">
            Each line answers: do we know it, is it met, and what backs it up.
          </p>
        </div>
        <EvidenceLedger
          entries={entries}
          label="What we checked"
          entryHeadingLevel={entryLevel}
        />
        <EvidenceLedgerKey />
      </section>

      {workers.length > 0 ? (
        <section aria-labelledby={sub("workers")} className="space-y-4">
          <SectionHeading level={headingLevel} id={sub("workers")}>
            People who meet every essential
          </SectionHeading>
          <p className="care-ledger-readable max-w-3xl text-muted-foreground">
            {result.ordering.explanation}
          </p>
          <ol className="care-ledger-readable grid gap-3 md:grid-cols-2">
            {workers.map((worker) => {
              const languages = worker.declaredCapabilities.languages;
              const communication =
                worker.declaredCapabilities.communicationCapabilities;
              return (
                <li
                  key={worker.workerProfileId}
                  className="rounded-xl border border-border bg-card p-4"
                >
                  <p className="font-bold text-foreground">
                    {worker.displayName}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {worker.organisationName}
                  </p>
                  {languages.length + communication.length > 0 ? (
                    <p className="mt-2 text-sm text-foreground/85">
                      Lists: {[...communication, ...languages].join(", ")}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>
      ) : null}

      <section
        aria-labelledby={sub("next")}
        className="rounded-[calc(var(--radius)+8px)] bg-primary p-6 text-primary-foreground md:p-8"
      >
        <SectionHeading
          level={headingLevel}
          id={sub("next")}
          className="text-2xl text-primary-foreground"
        >
          What next
        </SectionHeading>
        <p className="care-ledger-readable mt-2 max-w-2xl text-lg">
          {canLookForWorkers
            ? "Choose a worker and times in the matching planner. It starts a new request, so enter your essentials there again. They are not carried over yet."
            : "A person at MapAble can go through this with you. Everything you told us is kept."}
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          {canLookForWorkers ? (
            <Button
              asChild
              size="lg"
              variant="brandYellow"
              className="min-h-12 text-base"
            >
              <Link href="/care/match">Find workers and times</Link>
            </Button>
          ) : null}
          <Button
            asChild
            size="lg"
            variant="ghost"
            className="min-h-12 border-2 border-primary-foreground text-base text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground focus-visible:ring-accent"
          >
            <Link href="/contact">Talk to a person</Link>
          </Button>
        </div>
      </section>

      <section aria-labelledby={sub("continuity")} className="space-y-4">
        <SectionHeading level={headingLevel} id={sub("continuity")}>
          If things change
        </SectionHeading>
        <div className="care-ledger-readable grid gap-6 md:grid-cols-3">
          {(
            [
              ["Before", result.continuityPlan.beforeSupport],
              ["On the day", result.continuityPlan.duringSupport],
              ["If someone can't come", result.continuityPlan.ifUnavailable],
            ] as const
          ).map(([title, items]) => (
            <div
              key={title}
              className="space-y-2 border-t-2 border-foreground pt-3"
            >
              <p className="font-bold text-foreground">{title}</p>
              <ul className="list-disc space-y-1.5 pl-5 text-foreground/85">
                {items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <footer className="care-ledger-readable space-y-4 border-t border-border pt-6 text-sm text-muted-foreground">
        <dl className="grid gap-x-8 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(result.evidenceSummary).map(([key, value]) => (
            <div
              key={key}
              className="flex items-baseline justify-between gap-3 border-b border-dashed border-border pb-1"
            >
              <dt>{figureLabel(key)}</dt>
              <dd className="font-bold tabular-nums text-foreground">
                {value}
              </dd>
            </div>
          ))}
        </dl>
        <ul className="space-y-1">
          {result.safeguards.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p>
          Checked {SYDNEY_TIME.format(new Date(result.generatedAt))}, Sydney
          time.
        </p>
      </footer>
    </div>
  );
});

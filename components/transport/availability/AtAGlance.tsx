/**
 * The four answers a participant reads first. Each card has the question,
 * one plain sentence, availability where it applies, the evidence behind it,
 * and a link to the detail further down the page.
 */
import { EvidenceMark } from "@/components/care/evidence/EvidenceMarks";
import type {
  GlanceAnswer,
  GlanceTarget,
} from "@/lib/transport/availability/at-a-glance";

import { AvailabilityMark } from "./AvailabilityMark";

const LINK_WORDS: Record<GlanceAnswer["id"], string> = {
  venue_bays: "See what the venue said",
  car_parks: "See all car parks nearby",
  vehicle: "See vehicles and providers",
  drop_off: "See drop-off points on the map",
};

export function AtAGlance({
  answers,
  headingId,
  targets,
}: {
  answers: GlanceAnswer[];
  headingId: string;
  /** Element ids on the page for each kind of detail. */
  targets: Record<GlanceTarget, string>;
}) {
  return (
    <section aria-labelledby={headingId} className="space-y-4">
      <h3
        id={headingId}
        className="font-heading text-2xl font-bold text-foreground"
      >
        At a glance
      </h3>
      <ul className="m-0 grid list-none gap-4 p-0 md:grid-cols-2">
        {answers.map((answer) => (
          <li
            key={answer.id}
            className="flex flex-col gap-3 rounded-[calc(var(--radius)+8px)] border-2 border-border bg-card p-5"
          >
            <h4 className="text-lg font-bold leading-snug text-foreground">
              {answer.question}
            </h4>
            <p className="care-ledger-readable text-[0.9375rem] leading-relaxed text-foreground/85">
              {answer.answer}
            </p>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {answer.availability ? (
                <AvailabilityMark state={answer.availability} />
              ) : null}
              <EvidenceMark evidence={answer.evidence} />
            </div>
            <p className="mt-auto pt-1">
              <a
                href={`#${targets[answer.target]}`}
                className="inline-flex min-h-11 items-center font-bold text-primary underline underline-offset-4"
              >
                {LINK_WORDS[answer.id]}
              </a>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

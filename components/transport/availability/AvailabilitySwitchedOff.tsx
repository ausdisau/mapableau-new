import Link from "next/link";

/** Shown while MAPABLE_TRANSPORT_AVAILABILITY_ENABLED is off. Says so plainly. */
export function AvailabilitySwitchedOff({ title }: { title: string }) {
  return (
    <div className="mx-auto max-w-2xl space-y-5 px-5 py-14 lg:px-8">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
        MapAble Transport · Pilot
      </p>
      <h1 className="font-heading text-3xl font-bold text-foreground md:text-4xl">
        {title}
      </h1>
      <p className="care-ledger-readable text-lg leading-relaxed text-foreground/85">
        This tool isn&apos;t switched on yet. Nothing here is live, and nothing
        you do elsewhere on MapAble depends on it.
      </p>
      <p className="care-ledger-readable">
        <Link
          href="/transport"
          className="font-bold text-primary underline underline-offset-4"
        >
          Back to Transport
        </Link>
      </p>
    </div>
  );
}

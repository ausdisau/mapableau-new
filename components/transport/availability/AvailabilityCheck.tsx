"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { cn } from "@/app/lib/utils";
import {
  EvidenceLedger,
  EvidenceLedgerKey,
} from "@/components/care/evidence/EvidenceLedger";
import { Button } from "@/components/ui/button";
import { buildAtAGlance } from "@/lib/transport/availability/at-a-glance";
import { formatDistance } from "@/lib/transport/availability/geo";
import type {
  DestinationOption,
  ParticipantSnapshot,
} from "@/lib/transport/availability/snapshot";
import {
  formatSydneyDateTime,
  sydneyWallClockToIso,
  toSydneyWallClockInput,
} from "@/lib/transport/availability/sydney-clock";

import { AtAGlance } from "./AtAGlance";
import { CarParkBoard } from "./CarParkBoard";
import { TransportMap } from "./TransportMap";
import { useNow } from "./use-now";

const FIELD =
  "w-full rounded-xl border-2 border-input bg-background px-4 text-base text-foreground shadow-sm outline-none transition placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-accent/40 aria-[invalid=true]:border-destructive";
const HELP =
  "care-ledger-readable text-[0.9375rem] leading-relaxed text-muted-foreground";
const LABEL = "block text-base font-bold text-foreground";
const CHOICE =
  "flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border-2 border-border bg-card p-3 transition has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-accent/40";
const BOX = "mt-0.5 size-5 shrink-0 accent-[hsl(var(--primary))]";

const money = new Intl.NumberFormat("en-AU", {
  style: "currency",
  currency: "AUD",
});

function Step({
  number,
  title,
  intro,
  id,
  children,
}: {
  number: number;
  title: string;
  intro?: string;
  id: string;
  children: ReactNode;
}) {
  return (
    <fieldset
      aria-describedby={intro ? `${id}-intro` : undefined}
      className="border-t border-border pt-8 first-of-type:border-t-0 first-of-type:pt-0"
    >
      <legend className="sr-only">{title}</legend>
      <div className="grid gap-x-8 gap-y-4 md:grid-cols-[4.5rem_minmax(0,1fr)]">
        <span
          aria-hidden="true"
          className="care-ledger-section-number text-5xl font-bold md:row-span-2 md:pt-1"
        >
          {String(number).padStart(2, "0")}
        </span>
        <div className="space-y-1">
          <p
            aria-hidden="true"
            className="font-heading text-2xl font-bold text-foreground"
          >
            {title}
          </p>
          {intro ? (
            <p id={`${id}-intro`} className={HELP}>
              {intro}
            </p>
          ) : null}
        </div>
        <div className="space-y-5 md:col-start-2">{children}</div>
      </div>
    </fieldset>
  );
}

type Failure = { message: string; signIn: boolean };

export function AvailabilityCheck() {
  const id = useId();
  const pathname = usePathname();
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const searchTicket = useRef(0);

  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [options, setOptions] = useState<DestinationOption[] | null>(null);
  const [chosen, setChosen] = useState<DestinationOption | null>(null);
  const [arriveAt, setArriveAt] = useState(() =>
    toSydneyWallClockInput(new Date(Date.now() + 3_600_000)),
  );
  const [wheelchairVehicle, setWheelchairVehicle] = useState(false);
  const [problem, setProblem] = useState<{
    field: "place" | "time";
    message: string;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [result, setResult] = useState<ParticipantSnapshot | null>(null);
  const [status, setStatus] = useState("");

  const signInHref = `/login?callbackUrl=${encodeURIComponent(pathname || "/transport/availability")}`;

  async function search() {
    if (query.trim().length < 2) {
      setProblem({
        field: "place",
        message: "Type at least two letters of the place or suburb.",
      });
      return;
    }
    // Only the latest search may write results; an earlier one that answers
    // late must not replace them or pick a place the box no longer shows.
    const ticket = ++searchTicket.current;
    setProblem(null);
    setFailure(null);
    setSearching(true);
    setStatus("Searching…");
    try {
      const response = await fetch(
        `/api/transport/availability/destinations?q=${encodeURIComponent(query.trim())}`,
      );
      if (ticket !== searchTicket.current) return;
      if (response.status === 401) {
        setFailure({
          message: "Sign in to check parking and transport.",
          signIn: true,
        });
        setStatus("");
        return;
      }
      const data = (await response.json().catch(() => ({}))) as {
        options?: DestinationOption[];
        error?: string;
      };
      if (ticket !== searchTicket.current) return;
      if (!response.ok || !Array.isArray(data.options)) {
        throw new Error(
          typeof data.error === "string" ? data.error : "search failed",
        );
      }
      const found = data.options;
      setOptions(found);
      setChosen(found.length === 1 ? found[0]! : null);
      setStatus(
        found.length === 0
          ? "No places found."
          : `${found.length} ${found.length === 1 ? "place" : "places"} found.`,
      );
    } catch {
      if (ticket !== searchTicket.current) return;
      setFailure({
        message: "We couldn't search just now. Try again.",
        signIn: false,
      });
      setStatus("");
    } finally {
      if (ticket === searchTicket.current) setSearching(false);
    }
  }

  async function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runCheck();
  }

  async function runCheck() {
    if (!chosen) {
      setProblem({
        field: "place",
        message: "Search for the place you're going, then choose it.",
      });
      return;
    }
    const iso = sydneyWallClockToIso(arriveAt);
    if (!iso) {
      setProblem({
        field: "time",
        message: "Choose the date and time you want to arrive.",
      });
      return;
    }
    setProblem(null);
    setFailure(null);
    setLoading(true);
    setStatus("Checking…");
    const params = new URLSearchParams({
      arriveAt: iso,
      wheelchairVehicle: wheelchairVehicle ? "1" : "0",
    });
    params.set(chosen.kind === "place" ? "placeId" : "facilityId", chosen.id);
    try {
      const response = await fetch(`/api/transport/availability?${params}`);
      const data = (await response.json().catch(() => ({}))) as
        | ParticipantSnapshot
        | { error?: string };
      if (response.status === 401) {
        setFailure({
          message: "Sign in to check parking and transport.",
          signIn: true,
        });
        setStatus("");
        return;
      }
      if (!response.ok || !("ok" in data)) {
        throw new Error(
          "error" in data && typeof data.error === "string"
            ? data.error
            : "We couldn't check just now.",
        );
      }
      setResult(data);
      setStatus(`Your check for ${data.destination.name} is ready.`);
      requestAnimationFrame(() => resultHeading.current?.focus());
    } catch (caught) {
      setFailure({
        message:
          caught instanceof Error
            ? caught.message
            : "We couldn't check just now.",
        signIn: false,
      });
      setStatus("");
    } finally {
      setLoading(false);
    }
  }

  const placeError = problem?.field === "place" ? problem.message : null;
  const timeError = problem?.field === "time" ? problem.message : null;

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-10">
      <header className="max-w-3xl space-y-3">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
          MapAble Transport · Pilot
        </p>
        <h1
          id={`${id}-title`}
          className="font-heading text-4xl font-bold leading-tight text-foreground md:text-5xl"
        >
          Parking and transport, before you go
        </h1>
        <p className="care-ledger-readable text-lg leading-relaxed text-foreground/85">
          Choose where you&apos;re going and when. We show what is known about
          accessible parking, live car parks, vehicles providers say are free,
          and your NDIS transport details, and how far to trust each one.
          Nothing is booked or held.
        </p>
      </header>

      <form
        id={`${id}-form`}
        noValidate
        onSubmit={(event) => void check(event)}
        className="care-ledger-sheet space-y-8 p-6 pl-12 md:p-10 md:pl-14"
      >
        <Step
          number={1}
          id={`${id}-where`}
          title="Where are you going?"
          intro="A venue on MapAble, a suburb, or a station car park."
        >
          <div className="space-y-2">
            <label htmlFor={`${id}-q`} className={LABEL}>
              Place or suburb
            </label>
            {placeError ? (
              <p
                id={`${id}-q-error`}
                className="care-ledger-readable border-l-4 border-destructive pl-3 font-bold text-foreground"
              >
                {placeError}
              </p>
            ) : null}
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                id={`${id}-q`}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void search();
                  }
                }}
                aria-invalid={placeError ? true : undefined}
                aria-describedby={placeError ? `${id}-q-error` : undefined}
                autoComplete="off"
                className={cn(FIELD, "min-h-12 sm:flex-1")}
              />
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={() => void search()}
                loading={searching}
                className="min-h-12"
              >
                Search
              </Button>
            </div>
          </div>

          {options && options.length > 0 ? (
            <fieldset className="space-y-3">
              <legend className={LABEL}>Choose the place</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {options.map((option) => (
                  <label key={`${option.kind}-${option.id}`} className={CHOICE}>
                    <input
                      type="radio"
                      name={`${id}-destination`}
                      className={BOX}
                      checked={
                        chosen?.kind === option.kind && chosen.id === option.id
                      }
                      onChange={() => setChosen(option)}
                    />
                    <span className="care-ledger-readable">
                      <span className="block font-bold text-foreground">
                        {option.name}
                      </span>
                      {option.detail ? (
                        <span className="block text-sm text-muted-foreground">
                          {option.detail}
                        </span>
                      ) : null}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : options ? (
            <p className={HELP}>
              No places found. Try the suburb, or a nearby station. Only venues
              on MapAble with a location can be checked.
            </p>
          ) : null}
        </Step>

        <Step
          number={2}
          id={`${id}-when`}
          title="When do you want to arrive?"
          intro="Sydney time."
        >
          <div className="max-w-sm space-y-2">
            <label htmlFor={`${id}-time`} className={LABEL}>
              Date and time
            </label>
            {timeError ? (
              <p
                id={`${id}-time-error`}
                className="care-ledger-readable border-l-4 border-destructive pl-3 font-bold text-foreground"
              >
                {timeError}
              </p>
            ) : null}
            <input
              id={`${id}-time`}
              type="datetime-local"
              value={arriveAt}
              onChange={(event) => setArriveAt(event.target.value)}
              aria-invalid={timeError ? true : undefined}
              aria-describedby={timeError ? `${id}-time-error` : undefined}
              className={cn(FIELD, "min-h-12")}
            />
          </div>
        </Step>

        <Step number={3} id={`${id}-needs`} title="What do you need?">
          <label className={cn(CHOICE, "max-w-xl")}>
            <input
              type="checkbox"
              className={BOX}
              checked={wheelchairVehicle}
              onChange={(event) => setWheelchairVehicle(event.target.checked)}
            />
            <span className="care-ledger-readable text-foreground">
              I travel in my wheelchair, so I need a wheelchair-accessible
              vehicle
            </span>
          </label>
        </Step>

        <div className="flex flex-wrap items-center gap-4 border-t border-border pt-8 md:pl-[6.5rem]">
          <Button
            type="submit"
            variant="brandYellow"
            size="lg"
            loading={loading}
            className="min-h-12 px-8 text-base"
          >
            Check parking and transport
          </Button>
          <p className={HELP}>Checking books nothing.</p>
        </div>
      </form>

      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>

      {failure ? (
        <div
          role="alert"
          className="care-ledger-readable rounded-xl border-2 border-destructive bg-card p-5 text-foreground"
        >
          <p className="font-bold">{failure.message}</p>
          {failure.signIn ? (
            <p className="mt-2">
              <Link
                href={signInHref}
                className="font-bold text-primary underline underline-offset-4"
              >
                Sign in
              </Link>
            </p>
          ) : null}
        </div>
      ) : null}

      {result ? (
        <SnapshotView
          onRecheck={() => void runCheck()}
          rechecking={loading}
          snapshot={result}
          headingRef={resultHeading}
          idBase={id}
        />
      ) : null}
    </section>
  );
}

/** After this long, live readings in the result are too old to rely on. */
const RESULT_MAX_AGE_MS = 15 * 60 * 1000;

function SnapshotView({
  snapshot,
  headingRef,
  idBase,
  onRecheck,
  rechecking,
}: {
  onRecheck: () => void;
  rechecking: boolean;
  snapshot: ParticipantSnapshot;
  headingRef: RefObject<HTMLHeadingElement>;
  idBase: string;
}) {
  const now = useNow();
  const old = now - Date.parse(snapshot.generatedAt) > RESULT_MAX_AGE_MS;
  const glance = buildAtAGlance(snapshot, now);
  const contents = [
    { target: `${idBase}-glance`, label: "At a glance" },
    { target: `${idBase}-carparks`, label: "Car parks nearby" },
    { target: `${idBase}-vehicles`, label: "Vehicles and providers" },
    { target: `${idBase}-map`, label: "Map and list" },
    { target: `${idBase}-ledger`, label: "What we know" },
    { target: `${idBase}-next`, label: "What next" },
  ];
  const counts = [
    { label: "Known", value: snapshot.summary.known },
    { label: "Met", value: snapshot.summary.met },
    { label: "No evidence", value: snapshot.summary.unknown },
  ];
  return (
    <section aria-labelledby={`${idBase}-result`} className="space-y-10">
      {old ? (
        <div className="care-ledger-readable flex flex-wrap items-center gap-4 rounded-xl border-l-4 border-accent bg-card px-5 py-4">
          <p className="font-bold text-foreground">
            This check is from {formatSydneyDateTime(snapshot.generatedAt)}.
            Live car park readings in it are out of date.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={onRecheck}
            loading={rechecking}
          >
            Check again
          </Button>
        </div>
      ) : null}
      <div className="grid gap-6 rounded-[calc(var(--radius)+8px)] border border-border bg-card p-6 md:grid-cols-[minmax(0,1fr)_auto] md:p-8">
        <div className="min-w-0 space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
            Your trip
          </p>
          <h2
            id={`${idBase}-result`}
            ref={headingRef}
            tabIndex={-1}
            className="font-heading text-3xl font-bold leading-tight text-foreground outline-none focus-visible:ring-4 focus-visible:ring-accent/40"
          >
            {snapshot.destination.name}
          </h2>
          <p className="care-ledger-readable text-lg text-foreground/85">
            Arriving{" "}
            <span className="care-ledger-highlight font-bold">
              {formatSydneyDateTime(snapshot.arriveAt)}
            </span>
            {snapshot.destination.suburb
              ? `, ${snapshot.destination.suburb}`
              : ""}
          </p>
          <p className="care-ledger-readable">
            <a
              href={`#${idBase}-form`}
              className="inline-flex min-h-11 items-center font-bold text-primary underline underline-offset-4"
            >
              Change the place or time
            </a>
          </p>
        </div>
        <dl className="care-ledger-readable grid grid-cols-3 gap-4 self-end md:gap-6">
          {counts.map((count) => (
            <div key={count.label} className="text-center">
              <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {count.label}
              </dt>
              <dd className="font-heading text-4xl font-bold tabular-nums text-foreground">
                {count.value}
                <span className="sr-only"> of {snapshot.summary.total}</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <nav aria-labelledby={`${idBase}-contents`}>
        <h3 id={`${idBase}-contents`} className="sr-only">
          On this page
        </h3>
        <ul className="care-ledger-readable m-0 flex list-none flex-wrap gap-2 p-0">
          {contents.map((entry) => (
            <li key={entry.target}>
              <a
                href={`#${entry.target}`}
                className="inline-flex min-h-11 items-center rounded-xl border-2 border-border bg-card px-4 font-bold text-primary underline underline-offset-4"
              >
                {entry.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <AtAGlance
        answers={glance}
        headingId={`${idBase}-glance`}
        targets={{
          parking: `${idBase}-carparks`,
          transport: `${idBase}-vehicles`,
          around: `${idBase}-map`,
          ledger: `${idBase}-ledger`,
        }}
      />

      <CarParkBoard
        headingId={`${idBase}-carparks`}
        readings={snapshot.carParks.readings}
        enabled={snapshot.carParks.enabled}
        failed={snapshot.carParks.failed}
        incomplete={snapshot.carParks.incomplete}
      />

      <div className="grid gap-8 lg:grid-cols-2">
        <section aria-labelledby={`${idBase}-vehicles`} className="space-y-3">
          <h3
            id={`${idBase}-vehicles`}
            className="font-heading text-2xl font-bold text-foreground"
          >
            Vehicles providers say are free
          </h3>
          {snapshot.vehicleOffers.length === 0 ? (
            <p className={HELP}>
              No provider on MapAble has said a suitable vehicle is free around
              your time.
            </p>
          ) : (
            <ul className="care-ledger-readable m-0 list-none divide-y divide-border rounded-xl border border-border bg-card p-0">
              {snapshot.vehicleOffers.map((offer) => (
                <li
                  key={offer.organisationName}
                  className="flex items-baseline justify-between gap-4 px-5 py-4"
                >
                  <span className="font-bold text-foreground">
                    {offer.organisationName}
                  </span>
                  <span className="tabular-nums text-foreground">
                    {offer.vehicleCount}{" "}
                    {offer.vehicleCount === 1 ? "vehicle" : "vehicles"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className={HELP}>
            Said by the provider, not checked. A vehicle is only yours once a
            provider accepts your request.
          </p>
        </section>

        <section aria-labelledby={`${idBase}-providers`} className="space-y-3">
          <h3
            id={`${idBase}-providers`}
            className="font-heading text-2xl font-bold text-foreground"
          >
            NDIS-listed transport providers nearby
          </h3>
          {snapshot.providers.length === 0 ? (
            <p className={HELP}>
              None found within 15 km in the Provider Finder list MapAble has
              loaded.
            </p>
          ) : (
            <ul className="care-ledger-readable m-0 list-none divide-y divide-border rounded-xl border border-border bg-card p-0">
              {snapshot.providers.map((provider) => (
                <li key={provider.id} className="space-y-1 px-5 py-4">
                  <p className="font-bold text-foreground">{provider.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatDistance(provider.distanceMetres)} away
                    {provider.suburbOrAddress
                      ? ` · ${provider.suburbOrAddress}`
                      : ""}
                  </p>
                  {provider.phone ? (
                    <p className="text-sm">
                      <a
                        href={`tel:${provider.phone.replace(/[^\d+]/g, "")}`}
                        className="font-bold text-primary underline underline-offset-4"
                      >
                        Call {provider.phone}
                      </a>
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <p className={HELP}>
            From the NDIA Provider Finder. A listing says nothing about quality
            or whether they can take you.
          </p>
        </section>
      </div>

      <TransportMap
        // A new place starts a fresh view (positions are relative to it);
        // checking the same place again keeps the view.
        key={`${snapshot.destination.kind}-${snapshot.destination.id}`}
        model={snapshot.map}
        destinationName={snapshot.destination.name}
        headingId={`${idBase}-map`}
      />

      <section aria-labelledby={`${idBase}-ledger`} className="space-y-3">
        <h3
          id={`${idBase}-ledger`}
          className="font-heading text-2xl font-bold text-foreground"
        >
          What we know about getting there
        </h3>
        <EvidenceLedgerKey />
        <EvidenceLedger
          entries={snapshot.rows}
          label="What we know about getting there"
        />
      </section>

      {snapshot.priceLimits.length > 0 ? (
        <section aria-labelledby={`${idBase}-prices`} className="space-y-3">
          <h3
            id={`${idBase}-prices`}
            className="font-heading text-2xl font-bold text-foreground"
          >
            NDIS transport price limits
          </h3>
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="care-ledger-readable w-full text-left">
              <caption className="sr-only">
                NDIS transport price limits from the catalogue MapAble imported
              </caption>
              <thead className="border-b border-border text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th scope="col" className="px-5 py-3">
                    Support item
                  </th>
                  <th scope="col" className="px-5 py-3">
                    Number
                  </th>
                  <th scope="col" className="px-5 py-3 text-right">
                    Price limit
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {snapshot.priceLimits.map((item) => (
                  <tr key={item.code}>
                    <td className="px-5 py-3 font-bold text-foreground">
                      {item.name}
                    </td>
                    <td className="px-5 py-3 tabular-nums text-muted-foreground">
                      {item.code}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-foreground">
                      {money.format(item.priceLimitCents / 100)}
                      {item.unit ? (
                        <span className="text-muted-foreground">
                          {" "}
                          / {item.unit}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section
        aria-labelledby={`${idBase}-next`}
        className="rounded-[calc(var(--radius)+8px)] border-2 border-primary bg-card p-6 md:p-8"
      >
        <h3
          id={`${idBase}-next`}
          className="font-heading text-2xl font-bold text-foreground"
        >
          What next
        </h3>
        <ul className="care-ledger-readable mt-3 list-disc space-y-2 pl-5 text-foreground">
          <li>
            <Link
              href="/transport/request"
              className="font-bold text-primary underline underline-offset-4"
            >
              Request a trip
            </Link>{" "}
            starts a new request. What you chose here isn&apos;t carried over
            yet.
          </li>
          <li>
            If accessible parking matters, ask the venue before you go: its
            update may be out of date.
          </li>
          <li>
            Your plan or plan manager can tell you your transport budget.
            MapAble can&apos;t read it from the NDIA.
          </li>
        </ul>
      </section>
    </section>
  );
}

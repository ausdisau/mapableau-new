"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent, type ReactNode } from "react";

import { cn } from "@/app/lib/utils";
import { EvidenceLedger } from "@/components/care/evidence/EvidenceLedger";
import { EvidenceMark } from "@/components/care/evidence/EvidenceMarks";
import { Button } from "@/components/ui/button";
import {
  NEED_BAND_WORDS,
  TIME_BAND_WORDS,
} from "@/lib/transport/availability/demand-words";
import {
  buildOperationsDesk,
  type DeskSection,
} from "@/lib/transport/availability/operations-desk";
import type { ProviderWorkspace } from "@/lib/transport/availability/provider-workspace";
import {
  formatSydneyDateTime,
  sydneyWallClockToIso,
  toSydneyWallClockInput,
} from "@/lib/transport/availability/sydney-clock";

import { useNow } from "./use-now";

const FIELD =
  "w-full rounded-xl border-2 border-input bg-background px-4 text-base text-foreground shadow-sm outline-none transition placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-accent/40 aria-[invalid=true]:border-destructive";
const LABEL = "block text-base font-bold text-foreground";
const HELP =
  "care-ledger-readable text-[0.9375rem] leading-relaxed text-muted-foreground";
const CHOICE =
  "flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border-2 border-border bg-card px-3 transition has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-accent/40";
const BOX = "size-5 shrink-0 accent-[hsl(var(--primary))]";

const SECTION_LINK_WORDS: Record<DeskSection, string> = {
  vehicles: "Go to vehicle availability",
  venues: "Go to venue parking",
  demand: "Go to demand",
  standing: "Go to NDIS standing",
};

function Section({
  number,
  title,
  intro,
  id,
  children,
}: {
  number: number;
  title: string;
  intro: string;
  id: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="grid gap-x-8 gap-y-5 border-t border-border pt-10 md:grid-cols-[4.5rem_minmax(0,1fr)]"
    >
      <span
        aria-hidden="true"
        className="care-ledger-section-number text-5xl font-bold md:row-span-2 md:pt-1"
      >
        {String(number).padStart(2, "0")}
      </span>
      <div className="space-y-1">
        <h2
          id={id}
          className="font-heading text-2xl font-bold text-foreground md:text-3xl"
        >
          {title}
        </h2>
        <p className={cn(HELP, "max-w-3xl")}>{intro}</p>
      </div>
      <div className="min-w-0 space-y-6 md:col-start-2">{children}</div>
    </section>
  );
}

function Notice({
  tone,
  children,
}: {
  tone: "ok" | "error";
  children: ReactNode;
}) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "care-ledger-readable rounded-xl border-l-4 bg-card px-4 py-3 font-bold text-foreground",
        tone === "error" ? "border-destructive" : "border-primary",
      )}
    >
      {children}
    </p>
  );
}

type SendResult = { ok: true } | { ok: false; status: number; error: string };

/** Never throws: a dropped connection becomes a message, so controls recover. */
async function send(url: string, init: RequestInit): Promise<SendResult> {
  try {
    const response = await fetch(url, {
      ...init,
      headers: { "content-type": "application/json" },
    });
    if (response.ok) return { ok: true };
    const data = (await response.json().catch(() => ({}))) as {
      error?: string;
    };
    return {
      ok: false,
      status: response.status,
      error:
        typeof data.error === "string"
          ? data.error
          : "That didn't save. Try again.",
    };
  } catch {
    return {
      ok: false,
      status: 0,
      error: "We couldn't reach MapAble. Check your connection and try again.",
    };
  }
}

function featureWords(features: {
  wheelchairAccessible: boolean;
  ramp: boolean;
  lift: boolean;
  hoist: boolean;
}) {
  const words = [
    features.wheelchairAccessible ? "Wheelchair accessible" : null,
    features.ramp ? "ramp" : null,
    features.lift ? "lift" : null,
    features.hoist ? "hoist" : null,
  ].filter(Boolean);
  return words.length > 0 ? words.join(", ") : "No access features recorded";
}

function VehicleWindows({
  operator,
}: {
  operator: NonNullable<ProviderWorkspace["operator"]>;
}) {
  const id = useId();
  const router = useRouter();
  const activeVehicles = operator.vehicles.filter((vehicle) => vehicle.active);
  const [vehicleId, setVehicleId] = useState(activeVehicles[0]?.id ?? "");
  const [start, setStart] = useState(() =>
    toSydneyWallClockInput(new Date(Date.now() + 3_600_000)),
  );
  const [end, setEnd] = useState(() =>
    toSydneyWallClockInput(new Date(Date.now() + 9 * 3_600_000)),
  );
  const [available, setAvailable] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const startAt = sydneyWallClockToIso(start);
    const endAt = sydneyWallClockToIso(end);
    if (!vehicleId || !startAt || !endAt) {
      setMessage({
        tone: "error",
        text: "Choose a vehicle, a start and an end time.",
      });
      return;
    }
    setSaving(true);
    const result = await send("/api/transport/availability/vehicles", {
      method: "POST",
      body: JSON.stringify({
        organisationId: operator.organisationId,
        vehicleId,
        startAt,
        endAt,
        available,
      }),
    });
    setSaving(false);
    setMessage(
      result.ok
        ? { tone: "ok", text: "Published. Participants can see it now." }
        : { tone: "error", text: result.error },
    );
    if (result.ok) router.refresh();
  }

  async function withdraw(windowId: string) {
    const result = await send(
      `/api/transport/availability/vehicles?organisationId=${encodeURIComponent(operator.organisationId)}&windowId=${encodeURIComponent(windowId)}`,
      { method: "DELETE" },
    );
    if (result.ok) {
      setMessage({ tone: "ok", text: "Withdrawn." });
    } else if (result.status === 404) {
      // Usually a retry after the first withdrawal went through.
      setMessage({
        tone: "ok",
        text: "That window is no longer there. The list has been refreshed.",
      });
    } else {
      setMessage({ tone: "error", text: result.error });
    }
    if (result.ok || result.status === 404) router.refresh();
  }

  if (operator.vehicles.length === 0) {
    return (
      <p className={HELP}>
        Your organisation has no vehicles on MapAble yet. Add them in the fleet
        workspace first.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

      {operator.canManage ? (
        <form
          noValidate
          onSubmit={(event) => void publish(event)}
          className="care-ledger-sheet space-y-5 p-6 pl-12"
        >
          <div className="grid gap-5 md:grid-cols-3">
            <div className="space-y-2">
              <label htmlFor={`${id}-vehicle`} className={LABEL}>
                Vehicle
              </label>
              <select
                id={`${id}-vehicle`}
                value={vehicleId}
                onChange={(event) => setVehicleId(event.target.value)}
                className={cn(FIELD, "min-h-12")}
              >
                {activeVehicles.map((vehicle) => (
                  <option key={vehicle.id} value={vehicle.id}>
                    {vehicle.displayName}
                    {vehicle.registrationNumber
                      ? ` (${vehicle.registrationNumber})`
                      : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <label htmlFor={`${id}-start`} className={LABEL}>
                From (Sydney time)
              </label>
              <input
                id={`${id}-start`}
                type="datetime-local"
                value={start}
                onChange={(event) => setStart(event.target.value)}
                className={cn(FIELD, "min-h-12")}
              />
            </div>
            <div className="space-y-2">
              <label htmlFor={`${id}-end`} className={LABEL}>
                Until (Sydney time)
              </label>
              <input
                id={`${id}-end`}
                type="datetime-local"
                value={end}
                onChange={(event) => setEnd(event.target.value)}
                className={cn(FIELD, "min-h-12")}
              />
            </div>
          </div>
          <fieldset className="space-y-2">
            <legend className={LABEL}>This vehicle is</legend>
            <div className="flex flex-wrap gap-3">
              <label className={CHOICE}>
                <input
                  type="radio"
                  name={`${id}-state`}
                  className={BOX}
                  checked={available}
                  onChange={() => setAvailable(true)}
                />
                <span className="care-ledger-readable text-foreground">
                  Free for trips
                </span>
              </label>
              <label className={CHOICE}>
                <input
                  type="radio"
                  name={`${id}-state`}
                  className={BOX}
                  checked={!available}
                  onChange={() => setAvailable(false)}
                />
                <span className="care-ledger-readable text-foreground">
                  Out of service
                </span>
              </label>
            </div>
          </fieldset>
          <div className="flex flex-wrap items-center gap-4">
            <Button
              type="submit"
              variant="brandYellow"
              size="lg"
              loading={saving}
              className="min-h-12 px-8"
            >
              Publish window
            </Button>
            <p className={HELP}>
              Up to 24 hours per window, up to 60 days ahead. Publishing books
              nothing.
            </p>
          </div>
        </form>
      ) : (
        <p className={HELP}>
          You can see your fleet&apos;s windows. Someone with transport
          management permission publishes them.
        </p>
      )}

      <ul className="m-0 list-none space-y-4 p-0">
        {operator.vehicles.map((vehicle) => (
          <li
            key={vehicle.id}
            className="care-ledger-readable rounded-xl border border-border bg-card p-5"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-lg font-bold text-foreground">
                {vehicle.displayName}
                {vehicle.active ? null : (
                  <span className="ml-2 text-sm font-normal text-muted-foreground">
                    (inactive)
                  </span>
                )}
              </h3>
              <p className="text-sm text-muted-foreground">
                {featureWords(vehicle.features)}
              </p>
            </div>
            {vehicle.windows.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                No windows published ahead.
              </p>
            ) : (
              <ul className="m-0 mt-3 list-none divide-y divide-border p-0">
                {vehicle.windows.map((window) => (
                  <li
                    key={window.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-2.5"
                  >
                    <span className="text-foreground">
                      <span className="inline-flex items-center gap-2 font-bold text-foreground">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "inline-block size-3 shrink-0",
                            window.available
                              ? "rounded-full bg-primary"
                              : "rounded-sm bg-destructive",
                          )}
                        />
                        {window.available ? "Free" : "Out of service"}
                      </span>{" "}
                      {formatSydneyDateTime(window.startAt)} to{" "}
                      {formatSydneyDateTime(window.endAt)}
                    </span>
                    {operator.canManage ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void withdraw(window.id)}
                      >
                        Withdraw
                        <span className="sr-only">
                          {" "}
                          this window for {vehicle.displayName}
                        </span>
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function VenueParkingForm({
  venue,
}: {
  venue: ProviderWorkspace["venues"][number];
}) {
  const id = useId();
  const router = useRouter();
  const facts = venue.facts;
  const [baysTotal, setBaysTotal] = useState(
    facts.baysTotal.value?.toString() ?? "",
  );
  const [baysFreeNow, setBaysFreeNow] = useState("");
  const [dropOff, setDropOff] = useState<"yes" | "no" | "unsaid">(
    facts.dropOff.value === null
      ? "unsaid"
      : facts.dropOff.value
        ? "yes"
        : "no",
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  // Set on the first attempt and kept for retries of the same values.
  const [enteredAt, setEnteredAt] = useState<string | null>(null);

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const stamp = enteredAt ?? new Date().toISOString();
    if (!enteredAt) setEnteredAt(stamp);
    const total = Number(baysTotal);
    if (baysTotal.trim() === "" || !Number.isInteger(total) || total < 0) {
      setMessage({
        tone: "error",
        text: "Enter how many accessible bays the venue has, as a whole number.",
      });
      return;
    }
    const freeNow = baysFreeNow.trim() === "" ? null : Number(baysFreeNow);
    if (freeNow !== null && (!Number.isInteger(freeNow) || freeNow < 0)) {
      setMessage({
        tone: "error",
        text: "Enter the bays free right now as a whole number, or leave it blank.",
      });
      return;
    }
    if (freeNow !== null && freeNow > total) {
      setMessage({
        tone: "error",
        text: "Bays free now can't be more than the bays the venue has.",
      });
      return;
    }
    setSaving(true);
    const result = await send("/api/transport/availability/venue-parking", {
      method: "POST",
      body: JSON.stringify({
        placeId: venue.id,
        baysTotal: total,
        baysFreeNow: freeNow,
        dropOffAvailable: dropOff === "unsaid" ? null : dropOff === "yes",
        // When it was entered: a retry keeps this, so it can't look fresher.
        observedAt: stamp,
      }),
    });
    setSaving(false);
    setMessage(
      result.ok
        ? {
            tone: "ok",
            text: "Published. Participants see it as said by the venue, not checked.",
          }
        : { tone: "error", text: result.error },
    );
    if (result.ok) {
      setEnteredAt(null);
      setBaysFreeNow("");
      router.refresh();
    }
  }

  const current = [
    {
      label: "Accessible bays",
      fact: facts.baysTotal,
      value: facts.baysTotal.value?.toString() ?? "Not published",
    },
    {
      label: "Free now",
      fact: facts.baysFreeNow,
      value: facts.baysFreeNow.value?.toString() ?? "Not published",
    },
    {
      label: "Drop-off point",
      fact: facts.dropOff,
      value:
        facts.dropOff.value === null
          ? "Not published"
          : facts.dropOff.value
            ? "Yes"
            : "No",
    },
  ];

  return (
    <article
      aria-labelledby={`${id}-name`}
      className="care-ledger-sheet space-y-5 p-6 pl-12"
    >
      <div>
        <h3 id={`${id}-name`} className="text-xl font-bold text-foreground">
          {venue.name}
        </h3>
        {venue.suburb ? (
          <p className="text-sm text-muted-foreground">{venue.suburb}</p>
        ) : null}
      </div>

      <dl className="care-ledger-readable grid gap-4 sm:grid-cols-3">
        {current.map((item) => (
          <div key={item.label} className="space-y-1">
            <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              {item.label}
            </dt>
            <dd className="text-lg font-bold tabular-nums text-foreground">
              {item.value}
            </dd>
            <dd>
              <EvidenceMark evidence={item.fact.state} />
            </dd>
          </div>
        ))}
      </dl>

      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

      <form
        noValidate
        onSubmit={(event) => void publish(event)}
        className="space-y-5 border-t border-border pt-5"
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <label htmlFor={`${id}-total`} className={LABEL}>
              Accessible bays at the venue
            </label>
            <input
              id={`${id}-total`}
              inputMode="numeric"
              pattern="[0-9]*"
              value={baysTotal}
              onChange={(event) => {
                setBaysTotal(event.target.value);
                setEnteredAt(null);
              }}
              className={cn(FIELD, "min-h-12 max-w-[10rem]")}
            />
          </div>
          <div className="space-y-2">
            <label htmlFor={`${id}-free`} className={LABEL}>
              Free right now (optional)
            </label>
            <p id={`${id}-free-help`} className={HELP}>
              Participants see this for two hours.
            </p>
            <input
              id={`${id}-free`}
              inputMode="numeric"
              pattern="[0-9]*"
              value={baysFreeNow}
              onChange={(event) => {
                setBaysFreeNow(event.target.value);
                setEnteredAt(null);
              }}
              aria-describedby={`${id}-free-help`}
              className={cn(FIELD, "min-h-12 max-w-[10rem]")}
            />
          </div>
        </div>
        <fieldset className="space-y-2">
          <legend className={LABEL}>Accessible drop-off point</legend>
          <div className="flex flex-wrap gap-3">
            {(
              [
                ["yes", "Yes"],
                ["no", "No"],
                ["unsaid", "Don't say"],
              ] as const
            ).map(([value, words]) => (
              <label key={value} className={CHOICE}>
                <input
                  type="radio"
                  name={`${id}-dropoff`}
                  className={BOX}
                  checked={dropOff === value}
                  onChange={() => {
                    setDropOff(value);
                    setEnteredAt(null);
                  }}
                />
                <span className="care-ledger-readable text-foreground">
                  {words}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <Button
          type="submit"
          variant="brandYellow"
          size="lg"
          loading={saving}
          className="min-h-12 px-8"
        >
          Publish parking
        </Button>
      </form>
    </article>
  );
}

export function ProviderAvailabilityWorkspace({
  workspace,
}: {
  workspace: ProviderWorkspace;
}) {
  const id = useId();
  const operator = workspace.operator;
  const now = useNow(60_000);
  const desk = buildOperationsDesk(workspace, new Date(now));
  const anchors: Record<DeskSection, string> = {
    vehicles: `${id}-vehicles`,
    venues: `${id}-venues`,
    demand: `${id}-demand`,
    standing: `${id}-standing`,
  };
  const contents = [
    { target: `${id}-overview`, label: "Today at a glance" },
    ...(operator
      ? [{ target: anchors.vehicles, label: "Vehicle availability" }]
      : []),
    { target: anchors.venues, label: "Venue parking" },
    ...(operator
      ? [
          { target: anchors.demand, label: "Demand" },
          { target: anchors.standing, label: "NDIS standing" },
        ]
      : []),
  ];
  const tiles = [
    ...(operator
      ? [
          {
            label: "Vehicles in use",
            value: desk.summary.activeVehicles,
            note: `${desk.summary.wheelchairVehicles} wheelchair accessible`,
          },
          {
            label: "Free windows, next 7 days",
            value: desk.summary.freeWindowsAhead,
            note: "What participants can see",
          },
          {
            label: "Out of service, next 7 days",
            value: desk.summary.outOfServiceAhead,
            note: "Windows you marked",
          },
        ]
      : []),
    {
      label: "Venues",
      value: desk.summary.venues,
      note: "You publish parking for",
    },
  ];
  let section = 0;
  return (
    <div className="space-y-10">
      <header className="max-w-3xl space-y-3">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
          MapAble Transport · Operations desk · Pilot
        </p>
        <h1 className="font-heading text-4xl font-bold leading-tight text-foreground md:text-5xl">
          Publish availability
        </h1>
        <p className="care-ledger-readable text-lg leading-relaxed text-foreground/85">
          Tell participants when your vehicles are free and what accessible
          parking your venue has. They see it as &ldquo;said, not
          checked&rdquo;, with the time you said it. Demand is shown in groups
          only, never by person.
        </p>
      </header>

      {operator && operator.organisations.length > 1 ? (
        <nav aria-label="Your organisations" className="care-ledger-readable">
          <p className="text-sm font-bold text-foreground">Publishing for</p>
          <ul className="m-0 mt-2 flex list-none flex-wrap gap-2 p-0">
            {operator.organisations.map((organisation) => {
              const current = organisation.id === operator.organisationId;
              return (
                <li key={organisation.id}>
                  <Link
                    href={`/transport/availability/provider?organisationId=${encodeURIComponent(organisation.id)}`}
                    aria-current={current ? "page" : undefined}
                    className={cn(
                      "inline-flex min-h-11 items-center rounded-xl border-2 px-4 font-bold",
                      current
                        ? "border-primary bg-primary/5 text-foreground"
                        : "border-border bg-card text-primary underline underline-offset-4",
                    )}
                  >
                    {organisation.name}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      ) : null}

      <nav aria-labelledby={`${id}-contents`}>
        <h2 id={`${id}-contents`} className="sr-only">
          On this page
        </h2>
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

      <Section
        number={++section}
        id={`${id}-overview`}
        title="Today at a glance"
        intro="What participants can see from what you've published, and what needs a look. Nothing here changes on its own."
      >
        <dl className="care-ledger-readable grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {tiles.map((tile) => (
            <div
              key={tile.label}
              className="rounded-xl border-2 border-border bg-card p-4"
            >
              <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {tile.label}
              </dt>
              <dd className="font-heading text-4xl font-bold tabular-nums text-foreground">
                {tile.value}
              </dd>
              <dd className="text-sm text-muted-foreground">{tile.note}</dd>
            </div>
          ))}
        </dl>
        <div className="space-y-3">
          <h3 className="text-xl font-bold text-foreground">Needs attention</h3>
          {desk.alerts.length === 0 ? (
            <p className={HELP}>Nothing needs attention right now.</p>
          ) : (
            <ul className="care-ledger-readable m-0 list-none space-y-3 p-0">
              {desk.alerts.map((alert) => (
                <li
                  key={alert.id}
                  className="space-y-1 rounded-xl border-l-4 border-accent bg-card px-5 py-4"
                >
                  <p className="font-bold text-foreground">{alert.title}</p>
                  <p className="text-[0.9375rem] text-foreground/85">
                    {alert.detail}
                  </p>
                  <a
                    href={`#${anchors[alert.section]}`}
                    className="inline-flex min-h-11 items-center font-bold text-primary underline underline-offset-4"
                  >
                    {SECTION_LINK_WORDS[alert.section]}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Section>

      {operator ? (
        <>
          <Section
            number={++section}
            id={`${id}-vehicles`}
            title="Vehicle availability"
            intro="Publish when each vehicle is free for trips or out of service. Participants see a count per provider, never your registration numbers."
          >
            <VehicleWindows key={operator.organisationId} operator={operator} />
          </Section>
        </>
      ) : null}

      <Section
        number={++section}
        id={`${id}-venues`}
        title="Accessible parking at your venue"
        intro="For venue owners on MapAble. What you publish is recorded as the venue's own report, with your name and the time."
      >
        {workspace.venues.length === 0 ? (
          <p className={HELP}>
            You don&apos;t own a venue on MapAble yet. Claim your venue on the
            access map, and once the claim is approved you can publish its
            parking here.
          </p>
        ) : (
          <div className="grid gap-6 xl:grid-cols-2">
            {workspace.venues.map((venue) => (
              <VenueParkingForm key={venue.id} venue={venue} />
            ))}
          </div>
        )}
      </Section>

      {operator ? (
        <Section
          number={++section}
          id={`${id}-demand`}
          title="Where people need transport"
          intro={operator.demand.note}
        >
          {operator.demand.cells.length === 0 ? (
            <p className={HELP}>No group is big enough to show yet.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <table className="care-ledger-readable w-full text-left">
                <caption className="sr-only">
                  Trip requests by destination suburb, time of day and need
                </caption>
                <thead className="border-b border-border text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-5 py-3">
                      Destination suburb
                    </th>
                    <th scope="col" className="px-5 py-3">
                      Time of day
                    </th>
                    <th scope="col" className="px-5 py-3">
                      Need
                    </th>
                    <th scope="col" className="px-5 py-3 text-right">
                      Requests
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {operator.demand.cells.map((cell) => (
                    <tr key={`${cell.suburb}-${cell.timeBand}-${cell.need}`}>
                      <th
                        scope="row"
                        className="px-5 py-3 font-bold text-foreground"
                      >
                        {cell.suburb}
                      </th>
                      <td className="px-5 py-3 text-foreground">
                        {TIME_BAND_WORDS[cell.timeBand]}
                      </td>
                      <td className="px-5 py-3 text-foreground">
                        {NEED_BAND_WORDS[cell.need]}
                      </td>
                      <td className="px-5 py-3 text-right font-bold tabular-nums text-foreground">
                        {cell.count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {operator.demand.suppressedCells > 0 ? (
            <p className={HELP}>
              {operator.demand.suppressedCells} smaller{" "}
              {operator.demand.suppressedCells === 1
                ? "group is"
                : "groups are"}{" "}
              hidden.
            </p>
          ) : null}
        </Section>
      ) : null}

      {operator ? (
        <Section
          number={++section}
          id={`${id}-standing`}
          title="Your NDIS standing for transport"
          intro="What MapAble can say from public NDIS data, and what it can't."
        >
          <EvidenceLedger
            entries={operator.standingRows}
            label="Your NDIS standing for transport"
            entryHeadingLevel={3}
          />
          <p className={HELP}>
            <a
              href={operator.commissionRegisterUrl}
              className="font-bold text-primary underline underline-offset-4"
              rel="noreferrer"
              target="_blank"
            >
              Search the NDIS Commission register
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </p>
        </Section>
      ) : null}
    </div>
  );
}

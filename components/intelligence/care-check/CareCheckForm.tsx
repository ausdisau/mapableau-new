"use client";

import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";

import { cn } from "@/app/lib/utils";
import { Button } from "@/components/ui/button";

import { BACKUP_OPTIONS, CONTEXT_OPTIONS, SUPPORT_OPTIONS } from "./copy";
import { sydneyWallTimeToIso } from "./sydney-time";
import type { CareCheckRequest, LinkedTransport, WorkerOrder } from "./types";

const FIELD =
  "w-full rounded-xl border-2 border-input bg-background px-4 text-base text-foreground shadow-sm outline-none transition placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-accent/40 aria-[invalid=true]:border-destructive";
const INPUT = cn(FIELD, "min-h-12");
const AREA = cn(FIELD, "py-3 leading-relaxed");
const HELP =
  "care-ledger-readable text-[0.9375rem] leading-relaxed text-muted-foreground";
const LABEL = "block text-base font-bold text-foreground";
const CHOICE =
  "flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border-2 border-border bg-card p-3 transition has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-accent/40";
const BOX = "mt-0.5 size-5 shrink-0 accent-[hsl(var(--primary))]";

function lines(value: string): string[] {
  return value
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean);
}

function commas(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function Step({
  number,
  title,
  intro,
  children,
  id,
}: {
  number: number;
  title: string;
  intro?: string;
  children: ReactNode;
  id: string;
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

export function CareCheckForm({
  onSubmit,
  loading,
}: {
  onSubmit: (request: CareCheckRequest) => void;
  loading: boolean;
}) {
  const id = useId();
  const field = (name: string) => `${id}-${name}`;
  const summaryRef = useRef<HTMLDivElement>(null);

  const [goal, setGoal] = useState("");
  const [supportContext, setSupportContext] = useState("community");
  const [desiredStartAt, setDesiredStartAt] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("120");
  const [region, setRegion] = useState("");
  const [supportTypes, setSupportTypes] = useState<string[]>([]);
  const [highIntensity, setHighIntensity] = useState(false);
  const [communication, setCommunication] = useState("");
  const [communicationEssential, setCommunicationEssential] = useState(false);
  const [languages, setLanguages] = useState("");
  const [access, setAccess] = useState("");
  const [backupPreference, setBackupPreference] = useState("undecided");
  const [linkedTransport, setLinkedTransport] =
    useState<LinkedTransport>("not_sure");
  const [includeExistingRecords, setIncludeExistingRecords] = useState(false);
  const [workerOrder, setWorkerOrder] = useState<WorkerOrder>("rotate");
  const [errors, setErrors] = useState<
    Array<{ field: string; message: string }>
  >([]);

  const errorFor = (name: string) =>
    errors.find((error) => error.field === field(name))?.message;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found: Array<{ field: string; message: string }> = [];
    if (goal.trim().length < 3) {
      found.push({
        field: field("goal"),
        message: "Tell us what matters to you, in your own words.",
      });
    }
    const minutes = Number(durationMinutes);
    if (
      durationMinutes &&
      (!Number.isInteger(minutes) || minutes < 15 || minutes > 1440)
    ) {
      found.push({
        field: field("duration"),
        message: "How long should be whole minutes, between 15 and 1,440.",
      });
    }
    setErrors(found);
    if (found.length > 0) {
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    onSubmit({
      goal: goal.trim(),
      supportContext,
      desiredStartAt: desiredStartAt
        ? sydneyWallTimeToIso(desiredStartAt)
        : null,
      durationMinutes: durationMinutes ? minutes : null,
      supportTypes,
      communicationPreferences: lines(communication),
      communicationEssential,
      languages: commas(languages),
      accessRequirements: lines(access),
      region: region.trim() || null,
      linkedTransport,
      highIntensitySupportRequested: highIntensity,
      backupPreference,
      includeExistingRecords,
      workerOrder,
    });
  }

  function toggleSupport(option: string) {
    setSupportTypes((current) =>
      current.includes(option)
        ? current.filter((item) => item !== option)
        : [...current, option],
    );
  }

  return (
    <form
      noValidate
      onSubmit={submit}
      className="care-ledger-sheet space-y-10 p-6 pl-10 md:p-10 md:pl-14"
    >
      {errors.length > 0 ? (
        <div
          ref={summaryRef}
          tabIndex={-1}
          role="alert"
          aria-labelledby={field("errors-title")}
          className="rounded-xl border-2 border-destructive bg-card p-5 focus:outline-none focus-visible:ring-4 focus-visible:ring-accent/60"
        >
          <p
            id={field("errors-title")}
            className="font-heading text-xl font-bold text-foreground"
          >
            {errors.length === 1
              ? "One thing to fix"
              : `${errors.length} things to fix`}
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {errors.map((error) => (
              <li key={error.field}>
                <a
                  href={`#${error.field}`}
                  className="font-bold text-foreground underline underline-offset-4"
                >
                  {error.message}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <Step number={1} id={field("s1")} title="What matters to you">
        <div className="space-y-2">
          <label htmlFor={field("goal")} className={LABEL}>
            The outcome you want, in your words
          </label>
          <textarea
            id={field("goal")}
            rows={3}
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
            aria-invalid={errorFor("goal") ? true : undefined}
            aria-describedby={cn(
              field("goal-help"),
              errorFor("goal") && field("goal-error"),
            )}
            className={AREA}
          />
          <p id={field("goal-help")} className={HELP}>
            For example: get to my appointment on Friday with someone who knows
            how I communicate. We keep your words as you wrote them.
          </p>
          {errorFor("goal") ? (
            <p
              id={field("goal-error")}
              className="border-l-4 border-destructive pl-3 font-bold text-foreground"
            >
              <span className="sr-only">Error: </span>
              {errorFor("goal")}
            </p>
          ) : null}
        </div>
        <div className="space-y-2">
          <label htmlFor={field("context")} className={LABEL}>
            Where is it?
          </label>
          <select
            id={field("context")}
            value={supportContext}
            onChange={(event) => setSupportContext(event.target.value)}
            className={INPUT}
          >
            {CONTEXT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </Step>

      <Step number={2} id={field("s2")} title="When and where">
        <div className="grid gap-5 md:grid-cols-3">
          <div className="space-y-2">
            <label htmlFor={field("start")} className={LABEL}>
              Start, Sydney time
            </label>
            <input
              id={field("start")}
              type="datetime-local"
              value={desiredStartAt}
              onChange={(event) => setDesiredStartAt(event.target.value)}
              className={INPUT}
            />
          </div>
          <div className="space-y-2">
            <label htmlFor={field("duration")} className={LABEL}>
              How long, in minutes
            </label>
            <input
              id={field("duration")}
              type="number"
              inputMode="numeric"
              min={15}
              max={1440}
              step={15}
              value={durationMinutes}
              onChange={(event) => setDurationMinutes(event.target.value)}
              aria-invalid={errorFor("duration") ? true : undefined}
              aria-describedby={
                errorFor("duration") ? field("duration-error") : undefined
              }
              className={INPUT}
            />
            {errorFor("duration") ? (
              <p
                id={field("duration-error")}
                className="border-l-4 border-destructive pl-3 font-bold text-foreground"
              >
                <span className="sr-only">Error: </span>
                {errorFor("duration")}
              </p>
            ) : null}
          </div>
          <div className="space-y-2">
            <label htmlFor={field("region")} className={LABEL}>
              Area
            </label>
            <input
              id={field("region")}
              value={region}
              onChange={(event) => setRegion(event.target.value)}
              aria-describedby={field("region-help")}
              autoComplete="address-level2"
              className={INPUT}
            />
            <p id={field("region-help")} className={HELP}>
              Leave blank only if you turn on Care records in step 06. We then
              use your saved home area.
            </p>
          </div>
        </div>
      </Step>

      <Step
        number={3}
        id={field("s3")}
        title="What support"
        intro="Every worker shown must offer all the support you tick."
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {SUPPORT_OPTIONS.map((option) => (
            <label key={option} className={CHOICE}>
              <input
                type="checkbox"
                checked={supportTypes.includes(option)}
                onChange={() => toggleSupport(option)}
                className={BOX}
              />
              <span className="font-bold">{option}</span>
            </label>
          ))}
        </div>
        <label
          className={cn(
            CHOICE,
            "grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1",
          )}
        >
          <input
            type="checkbox"
            checked={highIntensity}
            onChange={(event) => setHighIntensity(event.target.checked)}
            className={cn(BOX, "row-span-2")}
            aria-describedby={field("hi-help")}
          />
          <span className="font-bold">I need high-intensity support</span>
          <span id={field("hi-help")} className={cn(HELP, "col-start-2")}>
            Only workers with a checked competency record are shown, and a
            coordinator looks too.
          </span>
        </label>
      </Step>

      <Step number={4} id={field("s4")} title="How we communicate">
        <div className="space-y-2">
          <label htmlFor={field("comm")} className={LABEL}>
            How workers should communicate with you
          </label>
          <textarea
            id={field("comm")}
            rows={3}
            value={communication}
            onChange={(event) => setCommunication(event.target.value)}
            aria-describedby={field("comm-help")}
            className={AREA}
          />
          <p id={field("comm-help")} className={HELP}>
            One per line. For example: ask me directly; give me time to answer;
            I use AAC.
          </p>
        </div>
        <label
          className={cn(
            CHOICE,
            "grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1",
          )}
        >
          <input
            type="checkbox"
            checked={communicationEssential}
            onChange={(event) =>
              setCommunicationEssential(event.target.checked)
            }
            className={cn(BOX, "row-span-2")}
            aria-describedby={field("ess-help")}
          />
          <span className="font-bold">These are essential</span>
          <span id={field("ess-help")} className={cn(HELP, "col-start-2")}>
            Only show workers whose records list every one. We never relax this
            to find someone.
          </span>
        </label>
        <div className="space-y-2">
          <label htmlFor={field("lang")} className={LABEL}>
            Languages a worker must use
          </label>
          <input
            id={field("lang")}
            value={languages}
            onChange={(event) => setLanguages(event.target.value)}
            aria-describedby={field("lang-help")}
            className={INPUT}
          />
          <p id={field("lang-help")} className={HELP}>
            Separate with commas. For example: Auslan, Vietnamese.
          </p>
        </div>
      </Step>

      <Step number={5} id={field("s5")} title="Access, backup and transport">
        <div className="space-y-2">
          <label htmlFor={field("access")} className={LABEL}>
            Access needs
          </label>
          <textarea
            id={field("access")}
            rows={3}
            value={access}
            onChange={(event) => setAccess(event.target.value)}
            aria-describedby={field("access-help")}
            className={AREA}
          />
          <p id={field("access-help")} className={HELP}>
            One per line. For example: power wheelchair clearance; accessible
            bathroom.
          </p>
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-2">
            <label htmlFor={field("backup")} className={LABEL}>
              If your worker can&rsquo;t come
            </label>
            <select
              id={field("backup")}
              value={backupPreference}
              onChange={(event) => setBackupPreference(event.target.value)}
              className={INPUT}
            >
              {BACKUP_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <label htmlFor={field("transport")} className={LABEL}>
              Do you need accessible transport?
            </label>
            <select
              id={field("transport")}
              value={linkedTransport}
              onChange={(event) =>
                setLinkedTransport(event.target.value as LinkedTransport)
              }
              className={INPUT}
            >
              <option value="not_sure">Not sure yet</option>
              <option value="required">Yes, as a separate booking</option>
              <option value="not_required">No</option>
            </select>
          </div>
        </div>
      </Step>

      <Step
        number={6}
        id={field("s6")}
        title="What MapAble may use"
        intro="You choose. Nothing here is on unless you turn it on."
      >
        <label
          className={cn(
            CHOICE,
            "grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 p-4",
          )}
        >
          <input
            type="checkbox"
            checked={includeExistingRecords}
            onChange={(event) =>
              setIncludeExistingRecords(event.target.checked)
            }
            className={cn(BOX, "row-span-2")}
            aria-describedby={field("records-help")}
          />
          <span className="font-bold">Use my Care records for this check</span>
          <span id={field("records-help")} className={cn(HELP, "col-start-2")}>
            Reads your saved preferences, access needs, safeguards, requests and
            shifts, for this check only. Providers you hid are always left out,
            whatever you choose here.
          </span>
        </label>
        <div className="space-y-2">
          <label htmlFor={field("order")} className={LABEL}>
            How to list workers
          </label>
          <select
            id={field("order")}
            value={workerOrder}
            onChange={(event) =>
              setWorkerOrder(event.target.value as WorkerOrder)
            }
            aria-describedby={field("order-help")}
            className={INPUT}
          >
            <option value="rotate">A fair order that changes each day</option>
            <option value="name">A to Z by name</option>
          </select>
          <p id={field("order-help")} className={HELP}>
            The order is never a ranking. The daily order means nobody is always
            first.
          </p>
        </div>
      </Step>

      <div className="flex flex-wrap items-center gap-4 border-t border-border pt-8 md:pl-[6.5rem]">
        <Button
          type="submit"
          size="lg"
          loading={loading}
          className="min-h-14 px-8 text-base"
        >
          {loading ? "Checking…" : "Check my request"}
        </Button>
        <p className={HELP}>Nothing is booked. You see the result first.</p>
      </div>
    </form>
  );
}

"use client";

import Link from "next/link";
import { useId, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { CareMatchResult } from "@/lib/care/matching/engine";
import type { RequirementKind } from "@/lib/care/matching/types";

type PlanResult = Extract<CareMatchResult, { kind: "plan" }> & { dataSource: "synthetic" | "live" };
type StopResult = Extract<CareMatchResult, { kind: "safeguarding_stop" }> & { dataSource: "synthetic" | "live" };
type ApiResult = PlanResult | StopResult;

type RequirementRow = {
  key: string;
  kind: RequirementKind;
  value: string;
  priority: "essential" | "preferred";
  requireVerified: boolean;
};

const KIND_OPTIONS: Array<{ value: RequirementKind; label: string; placeholder: string }> = [
  { value: "communication_method", label: "Communicates using", placeholder: "AAC, Auslan, Key Word Sign" },
  { value: "access_skill", label: "Skilled in", placeholder: "power wheelchair, hoist transfer" },
  { value: "support_type", label: "Type of support", placeholder: "Community access" },
  { value: "language", label: "Speaks", placeholder: "Vietnamese" },
  { value: "credential", label: "Holds", placeholder: "first aid" },
  { value: "familiar_worker", label: "Someone I already know", placeholder: "" },
];

const SHARE_FIELDS: Array<{ key: string; label: string; defaultOn: boolean }> = [
  { key: "preferred_name", label: "Your preferred name", defaultOn: true },
  { key: "communication_summary", label: "How to communicate with you", defaultOn: true },
  { key: "what_matters_today", label: "What matters to you for this support", defaultOn: true },
  { key: "access_requirements", label: "Your access requirements for this support", defaultOn: false },
];

const MET_TEXT = { yes: "Meets", no: "Does not meet", unknown: "Unknown" } as const;
const MET_MARK = { yes: "✓", no: "✗", unknown: "?" } as const;

let rowCounter = 0;
function newRow(partial?: Partial<RequirementRow>): RequirementRow {
  rowCounter += 1;
  return {
    key: `row-${rowCounter}`,
    kind: "communication_method",
    value: "",
    priority: "essential",
    requireVerified: false,
    ...partial,
  };
}

function formatWhen(iso: string | null): string {
  if (!iso) return "Unknown";
  return new Intl.DateTimeFormat("en-AU", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Australia/Sydney",
    timeZoneName: "short",
  }).format(new Date(iso));
}

function formatDate(iso: string | null): string {
  if (!iso) return "No date recorded";
  return new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}

function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `k-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function HumanLink({ className }: { className?: string }) {
  return (
    <Link href="/contact" className={`font-medium text-primary underline underline-offset-4 ${className ?? ""}`}>
      Talk to a person
    </Link>
  );
}

export function CareMatchPlanner() {
  const ids = useId();
  const [goal, setGoal] = useState("");
  // Fixed key for the first row: newRow() runs only in event handlers, so the
  // server and client render the same ids.
  const [rows, setRows] = useState<RequirementRow[]>([
    { key: "row-initial", kind: "communication_method", value: "", priority: "essential", requireVerified: false },
  ]);
  const [region, setRegion] = useState("");
  const [startLocal, setStartLocal] = useState("");
  const [duration, setDuration] = useState("120");
  const [repeat, setRepeat] = useState<"none" | "weekly" | "fortnightly">("none");
  const [repeatCount, setRepeatCount] = useState("4");
  const [flexibility, setFlexibility] = useState("0");
  const [backupPreference, setBackupPreference] = useState("undecided");
  const [orderBy, setOrderBy] = useState("rotation");
  const [historyConsent, setHistoryConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ApiResult | null>(null);
  const [lastRequest, setLastRequest] = useState<Record<string, unknown> | null>(null);
  const [chosen, setChosen] = useState<{ workerProfileId: string; displayName: string; occurrenceIds: string[] } | null>(null);
  const [shareFields, setShareFields] = useState<string[]>(SHARE_FIELDS.filter((f) => f.defaultOn).map((f) => f.key));
  const [commitState, setCommitState] = useState<{
    status: "idle" | "sending" | "done" | "error" | "withdrawn";
    message?: string;
    careRequestId?: string;
  }>({ status: "idle" });
  const commitKey = useRef<string | null>(null);
  const resultsHeading = useRef<HTMLHeadingElement>(null);

  const canRun = goal.trim().length > 0 && !loading;

  function loadExample() {
    setGoal("Dinner with my friends on Friday nights. I use my AAC device to talk.");
    setRows([
      newRow({ kind: "communication_method", value: "AAC", requireVerified: true }),
      newRow({ kind: "access_skill", value: "power wheelchair" }),
      newRow({ kind: "support_type", value: "Community access" }),
      newRow({ kind: "familiar_worker", value: "known", priority: "preferred" }),
      newRow({ kind: "language", value: "Mandarin", priority: "preferred" }),
    ]);
    setRegion("Inner West, NSW");
    setStartLocal("2027-01-08T18:00");
    setDuration("240");
    setRepeat("weekly");
    setRepeatCount("4");
    setBackupPreference("known_backup");
  }

  function buildRequest(seed?: string, overrideOrder?: string) {
    const schedule = startLocal
      ? {
          startAt: new Date(startLocal).toISOString(),
          durationMinutes: Number(duration) || 60,
          timezone: "Australia/Sydney",
          flexibilityMinutes: Number(flexibility) || 0,
          recurrence: repeat === "none" ? null : { frequency: repeat, count: Number(repeatCount) || 1 },
        }
      : null;
    return {
      goal: goal.trim(),
      requirements: rows
        .filter((row) => row.kind === "familiar_worker" || row.value.trim())
        .map((row) => ({
          kind: row.kind,
          value: row.kind === "familiar_worker" ? "known" : row.value.trim(),
          priority: row.priority,
          requireVerified: row.requireVerified,
        })),
      region: region.trim() || null,
      schedule,
      backupPreference,
      orderBy: overrideOrder ?? orderBy,
      sharedFields: shareFields,
      consentScopes: historyConsent ? ["care.summary"] : [],
      ...(seed ? { seed } : {}),
    };
  }

  async function run(options?: { keepSeed?: boolean; order?: string }) {
    setLoading(true);
    setError(null);
    setChosen(null);
    setCommitState({ status: "idle" });
    const seed = options?.keepSeed && result?.kind === "plan" ? result.ordering.seed : undefined;
    const body = buildRequest(seed, options?.order);
    try {
      const response = await fetch("/api/care/matching", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error ?? "Care matching could not run.");
        setResult(null);
        return;
      }
      setLastRequest(body);
      setResult(data as ApiResult);
      requestAnimationFrame(() => resultsHeading.current?.focus());
    } catch {
      setError("Care matching could not run. Check your connection, or talk to a person.");
    } finally {
      setLoading(false);
    }
  }

  async function confirmCommitment() {
    if (!chosen || !lastRequest || commitState.status === "sending") return;
    // One key per confirm intent: a double tap or retry replays, never duplicates.
    commitKey.current ??= newKey();
    setCommitState({ status: "sending" });
    try {
      const response = await fetch("/api/care/matching/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: commitKey.current,
          request: { ...lastRequest, sharedFields: shareFields },
          workerProfileId: chosen.workerProfileId,
          occurrenceIds: chosen.occurrenceIds,
          sharedFields: shareFields,
          confirmed: true,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setCommitState({ status: "error", message: data.error ?? "Nothing was committed." });
        return;
      }
      const times = `${chosen.occurrenceIds.length} time${chosen.occurrenceIds.length === 1 ? "" : "s"}`;
      setCommitState(
        data.mode === "live"
          ? {
              status: "done",
              careRequestId: data.careRequestId,
              message: `Request sent to ${chosen.displayName} for ${times}. Nothing is booked until ${chosen.displayName} accepts. You can withdraw until then.`,
            }
          : {
              status: "done",
              message: `Practice request recorded for ${chosen.displayName} for ${times}. Nobody was contacted and no booking or payment was made.`,
            },
      );
    } catch {
      setCommitState({ status: "error", message: "Nothing was committed. Check your connection and try again." });
    }
  }

  async function withdraw() {
    if (!commitState.careRequestId) return;
    try {
      const response = await fetch(
        `/api/care/matching/commitments/${encodeURIComponent(commitState.careRequestId)}/withdraw`,
        { method: "POST" },
      );
      const data = await response.json();
      if (!response.ok) {
        setCommitState((state) => ({ ...state, status: "error", message: data.error ?? "Could not withdraw." }));
        return;
      }
      setCommitState({
        status: "withdrawn",
        message:
          data.acceptedShiftsUnchanged > 0
            ? `Withdrawn ${data.withdrawnOffers} time(s). ${data.acceptedShiftsUnchanged} time(s) were already accepted; to cancel those, talk to a person.`
            : "Withdrawn. The worker can no longer accept, and your shared details are no longer available to them.",
      });
    } catch {
      setCommitState((state) => ({ ...state, status: "error", message: "Could not withdraw. Check your connection and try again." }));
    }
  }

  const plan = result?.kind === "plan" ? result : null;
  const occurrenceCount = plan?.occurrences.length ?? 0;

  const choosableTimes = useMemo(() => {
    if (!plan || !chosen) return [];
    return plan.occurrences.filter((item) => item.options.some((o) => o.workerProfileId === chosen.workerProfileId));
  }, [plan, chosen]);

  function choose(workerProfileId: string, displayName: string) {
    if (!plan) return;
    const occurrenceIds = plan.occurrences
      .filter((item) => item.options.some((o) => o.workerProfileId === workerProfileId))
      .map((item) => item.occurrence.id);
    commitKey.current = null;
    setCommitState({ status: "idle" });
    setChosen({ workerProfileId, displayName, occurrenceIds });
  }

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <h1 className="font-heading text-3xl font-bold">Find support that fits you</h1>
        <p className="max-w-3xl text-muted-foreground">
          Tell us what you want to do and what matters. You will see workers who meet every
          essential you set, or a clear &ldquo;no safe match&rdquo; with the reasons. MapAble
          does not choose for you and there is no hidden score.
        </p>
        <p>
          Prefer to do this with someone? <HumanLink />.
        </p>
      </div>

      <Card variant="elevated">
        <CardContent className="space-y-8 pt-6">
          <div className="space-y-2">
            <label htmlFor={`${ids}-goal`} className="block font-semibold">
              What do you want to do? Use your own words.
            </label>
            <textarea
              id={`${ids}-goal`}
              rows={3}
              value={goal}
              onChange={(event) => setGoal(event.target.value)}
              aria-describedby={`${ids}-goal-help`}
              className="w-full rounded-lg border border-input bg-background px-4 py-3"
            />
            <p id={`${ids}-goal-help`} className="text-sm text-muted-foreground">
              Take your time. Your words are shown back to you and are never used to pick a worker.
            </p>
            <Button type="button" variant="outline" onClick={loadExample}>
              Fill in the Friday dinner example
            </Button>
          </div>

          <fieldset className="space-y-4">
            <legend className="font-semibold">What does your worker need?</legend>
            <p className="text-sm text-muted-foreground">
              Essential means you will only see workers who meet it. Preferred is shown but never
              hides anyone. Current NDIS Worker Screening is always essential.
            </p>
            {rows.map((row, index) => {
              const kind = KIND_OPTIONS.find((option) => option.value === row.kind)!;
              return (
                <div key={row.key} className="grid gap-3 rounded-lg border p-4 md:grid-cols-[1fr_1.4fr_auto_auto_auto] md:items-end">
                  <div className="space-y-1">
                    <label htmlFor={`${row.key}-kind`} className="text-sm font-medium">
                      Requirement {index + 1}
                    </label>
                    <select
                      id={`${row.key}-kind`}
                      value={row.kind}
                      onChange={(event) =>
                        setRows((all) => all.map((r) => (r.key === row.key ? { ...r, kind: event.target.value as RequirementKind } : r)))
                      }
                      className="min-h-11 w-full rounded-lg border border-input bg-background px-3"
                    >
                      {KIND_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  {row.kind === "familiar_worker" ? (
                    <p className="text-sm text-muted-foreground md:pb-3">
                      Someone who has supported you before.
                    </p>
                  ) : (
                    <div className="space-y-1">
                      <label htmlFor={`${row.key}-value`} className="text-sm font-medium">
                        Details
                      </label>
                      <input
                        id={`${row.key}-value`}
                        value={row.value}
                        placeholder={kind.placeholder}
                        onChange={(event) =>
                          setRows((all) => all.map((r) => (r.key === row.key ? { ...r, value: event.target.value } : r)))
                        }
                        className="min-h-11 w-full rounded-lg border border-input bg-background px-3"
                      />
                    </div>
                  )}
                  <div className="space-y-1">
                    <label htmlFor={`${row.key}-priority`} className="text-sm font-medium">
                      How important
                    </label>
                    <select
                      id={`${row.key}-priority`}
                      value={row.priority}
                      onChange={(event) =>
                        setRows((all) =>
                          all.map((r) => (r.key === row.key ? { ...r, priority: event.target.value as RequirementRow["priority"] } : r)),
                        )
                      }
                      className="min-h-11 w-full rounded-lg border border-input bg-background px-3"
                    >
                      <option value="essential">Essential</option>
                      <option value="preferred">Preferred</option>
                    </select>
                  </div>
                  <div className="flex min-h-11 items-center gap-2">
                    <input
                      id={`${row.key}-verified`}
                      type="checkbox"
                      className="size-5"
                      checked={row.requireVerified}
                      disabled={row.kind === "familiar_worker"}
                      onChange={(event) =>
                        setRows((all) => all.map((r) => (r.key === row.key ? { ...r, requireVerified: event.target.checked } : r)))
                      }
                    />
                    <label htmlFor={`${row.key}-verified`} className="text-sm">
                      Must be verified
                    </label>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setRows((all) => all.filter((r) => r.key !== row.key))}
                    aria-label={`Remove requirement ${index + 1}`}
                  >
                    Remove
                  </Button>
                </div>
              );
            })}
            <Button type="button" variant="outline" onClick={() => setRows((all) => [...all, newRow()])}>
              Add a requirement
            </Button>
          </fieldset>

          <fieldset className="grid gap-4 md:grid-cols-3">
            <legend className="mb-2 font-semibold md:col-span-3">When and where</legend>
            <div className="space-y-1">
              <label htmlFor={`${ids}-start`} className="text-sm font-medium">Start (Sydney time)</label>
              <input id={`${ids}-start`} type="datetime-local" value={startLocal} onChange={(e) => setStartLocal(e.target.value)} className="min-h-11 w-full rounded-lg border border-input bg-background px-3" />
            </div>
            <div className="space-y-1">
              <label htmlFor={`${ids}-duration`} className="text-sm font-medium">How long, in minutes</label>
              <input id={`${ids}-duration`} type="number" min={15} max={1440} step={15} value={duration} onChange={(e) => setDuration(e.target.value)} className="min-h-11 w-full rounded-lg border border-input bg-background px-3" />
            </div>
            <div className="space-y-1">
              <label htmlFor={`${ids}-flex`} className="text-sm font-medium">I can start earlier or later by</label>
              <select id={`${ids}-flex`} value={flexibility} onChange={(e) => setFlexibility(e.target.value)} className="min-h-11 w-full rounded-lg border border-input bg-background px-3">
                <option value="0">Not at all</option>
                <option value="15">15 minutes</option>
                <option value="30">30 minutes</option>
                <option value="60">1 hour</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor={`${ids}-repeat`} className="text-sm font-medium">Repeat</label>
              <select id={`${ids}-repeat`} value={repeat} onChange={(e) => setRepeat(e.target.value as typeof repeat)} className="min-h-11 w-full rounded-lg border border-input bg-background px-3">
                <option value="none">Just once</option>
                <option value="weekly">Every week</option>
                <option value="fortnightly">Every fortnight</option>
              </select>
            </div>
            {repeat !== "none" ? (
              <div className="space-y-1">
                <label htmlFor={`${ids}-count`} className="text-sm font-medium">How many times</label>
                <input id={`${ids}-count`} type="number" min={1} max={26} value={repeatCount} onChange={(e) => setRepeatCount(e.target.value)} className="min-h-11 w-full rounded-lg border border-input bg-background px-3" />
              </div>
            ) : null}
            <div className="space-y-1">
              <label htmlFor={`${ids}-region`} className="text-sm font-medium">Area</label>
              <input id={`${ids}-region`} value={region} placeholder="Inner West, NSW" onChange={(e) => setRegion(e.target.value)} className="min-h-11 w-full rounded-lg border border-input bg-background px-3" />
            </div>
          </fieldset>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor={`${ids}-backup`} className="font-medium">If my worker cancels</label>
              <select id={`${ids}-backup`} value={backupPreference} onChange={(e) => setBackupPreference(e.target.value)} className="min-h-11 w-full rounded-lg border border-input bg-background px-3">
                <option value="undecided">Ask me first</option>
                <option value="same_worker_only">Only my worker. Do not offer anyone else</option>
                <option value="known_backup">Offer someone I already know</option>
                <option value="verified_provider_pool">Offer verified workers from the same provider</option>
                <option value="participant_selects_each_time">Show me everyone who fits and I choose</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor={`${ids}-order`} className="font-medium">Show options</label>
              <select id={`${ids}-order`} value={orderBy} onChange={(e) => setOrderBy(e.target.value)} className="min-h-11 w-full rounded-lg border border-input bg-background px-3">
                <option value="rotation">In a fair rotating order</option>
                <option value="earliest_start">Earliest start first</option>
                <option value="most_preferences_met">Most of my preferences first</option>
                <option value="familiar_first">People I know first</option>
                <option value="name">By name</option>
              </select>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-lg border p-4">
            <input id={`${ids}-consent`} type="checkbox" className="mt-1 size-5" checked={historyConsent} onChange={(e) => setHistoryConsent(e.target.checked)} />
            <label htmlFor={`${ids}-consent`}>
              <span className="block font-medium">Let MapAble read my care history for this request</span>
              <span className="text-sm text-muted-foreground">
                Used only to see who has supported you before and any training specific to you.
                Off unless you turn it on. Without it, &ldquo;someone I know&rdquo; shows as unknown.
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <Button type="button" size="lg" loading={loading} disabled={!canRun} onClick={() => void run()}>
              Find options
            </Button>
            {!goal.trim() ? (
              <span className="text-sm text-muted-foreground">Add what you want to do first.</span>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {error ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-destructive">
          {error} <HumanLink />
        </p>
      ) : null}

      <div aria-live="polite" className="space-y-6">
        {result?.kind === "safeguarding_stop" ? (
          <Card variant="outlined">
            <CardContent className="space-y-3 pt-6">
              <h2 ref={resultsHeading} tabIndex={-1} className="text-xl font-semibold">
                We have stopped so a person can help
              </h2>
              <p>{result.message}</p>
              <p className="text-sm text-muted-foreground">Your words, kept as you wrote them:</p>
              <blockquote className="rounded-lg border-l-4 border-primary bg-muted/40 p-3">{result.yourWordsKept}</blockquote>
              <p>
                <HumanLink /> now. If you are in danger, call 000.
              </p>
            </CardContent>
          </Card>
        ) : null}

        {plan ? (
          <>
            <div className="space-y-2">
              <h2 ref={resultsHeading} tabIndex={-1} className="text-2xl font-semibold">
                {plan.noSafeMatch
                  ? "No safe match yet"
                  : plan.totalOptionsMeetingEssentials === 1
                    ? "1 worker meets every essential"
                    : `${plan.totalOptionsMeetingEssentials} workers meet every essential`}
              </h2>
              {plan.dataSource === "synthetic" ? (
                <p className="rounded-lg border border-amber-600/40 bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
                  Practice mode: these are made-up workers for testing. Nobody real is contacted.
                </p>
              ) : null}
              <p className="text-muted-foreground">You asked for: &ldquo;{plan.goalInYourWords}&rdquo;</p>
            </div>

            <section aria-labelledby={`${ids}-ledger`} className="space-y-3">
              <h3 id={`${ids}-ledger`} className="text-lg font-semibold">Your requirements</h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
                  <caption className="sr-only">For each requirement: whether we know it, how many options meet it, and how many on verified evidence</caption>
                  <thead>
                    <tr className="border-b">
                      <th scope="col" className="py-2 pr-3">Requirement</th>
                      <th scope="col" className="py-2 pr-3">Importance</th>
                      <th scope="col" className="py-2 pr-3">Options meeting it</th>
                      <th scope="col" className="py-2 pr-3">On verified evidence</th>
                      <th scope="col" className="py-2 pr-3">Latest evidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.ledger.map((entry) => (
                      <tr key={entry.requirementId} className="border-b align-top">
                        <th scope="row" className="py-2 pr-3 font-medium">
                          {entry.label}
                          {entry.locked ? <span className="block text-xs font-normal text-muted-foreground">Always required</span> : null}
                        </th>
                        <td className="py-2 pr-3">{entry.priority === "essential" ? "Essential" : "Preferred"}</td>
                        <td className="py-2 pr-3">{entry.optionsMeeting}</td>
                        <td className="py-2 pr-3">{entry.optionsMeetingVerified}</td>
                        <td className="py-2 pr-3">{formatDate(entry.latestEvidenceDate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-sm text-muted-foreground">
                Checked {plan.counts.considered} worker records. {plan.counts.hiddenByYourChoice} hidden because you hid their provider.{" "}
                {plan.counts.blockedByEssentials} did not meet an essential. {plan.counts.excludedByPlatformChecks} did not pass platform checks.
              </p>
            </section>

            {plan.noSafeMatch ? (
              <Card variant="outlined">
                <CardContent className="space-y-3 pt-6">
                  <p className="font-medium">{plan.noSafeMatch.message}</p>
                  {plan.noSafeMatch.reasons.length > 0 ? (
                    <>
                      <p>What stopped a match:</p>
                      <ul className="list-disc space-y-1 pl-6">
                        {plan.noSafeMatch.reasons.map((reason) => (
                          <li key={reason.requirementLabel}>
                            {reason.requirementLabel}: {reason.optionsBlocked} worker{reason.optionsBlocked === 1 ? "" : "s"} did not meet this, or it is unknown
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                  <p>
                    You can change your requirements if you choose.{" "}
                    <Link href={plan.noSafeMatch.humanSupport.href} className="font-medium text-primary underline underline-offset-4">
                      {plan.noSafeMatch.humanSupport.label}
                    </Link>
                  </p>
                </CardContent>
              </Card>
            ) : null}

            {plan.options.length > 0 ? (
              <section aria-labelledby={`${ids}-options`} className="space-y-3">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <h3 id={`${ids}-options`} className="text-lg font-semibold">Options</h3>
                  <div className="space-y-1">
                    <label htmlFor={`${ids}-reorder`} className="text-sm font-medium">Order</label>
                    <select
                      id={`${ids}-reorder`}
                      value={orderBy}
                      onChange={(e) => {
                        setOrderBy(e.target.value);
                        void run({ keepSeed: true, order: e.target.value });
                      }}
                      className="min-h-11 rounded-lg border border-input bg-background px-3"
                    >
                      <option value="rotation">Fair rotating order</option>
                      <option value="earliest_start">Earliest start first</option>
                      <option value="most_preferences_met">Most of my preferences first</option>
                      <option value="familiar_first">People I know first</option>
                      <option value="name">By name</option>
                    </select>
                  </div>
                </div>
                <p className="text-sm text-muted-foreground">{plan.ordering.explanation}</p>
                <ul className="space-y-4">
                  {plan.options.map((option) => (
                    <li key={option.workerProfileId}>
                      <Card variant="outlined">
                        <CardContent className="space-y-3 pt-6">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <h4 className="text-lg font-semibold">{option.displayName}</h4>
                            <span className="text-sm text-muted-foreground">{option.organisationName}</span>
                          </div>
                          <p className="text-sm">
                            {option.familiar ? "Has supported you before. " : ""}
                            {option.preferredTotal > 0
                              ? `Meets ${option.preferredMetCount} of ${option.preferredTotal} preferences.`
                              : ""}
                          </p>
                          <ul className="space-y-1 text-sm">
                            {option.requirements.map((req) => (
                              <li key={req.requirementId} className="flex gap-2">
                                <span aria-hidden="true" className="w-4 shrink-0 font-bold">{MET_MARK[req.met]}</span>
                                <span>
                                  <span className="font-medium">{MET_TEXT[req.met]}:</span> {req.label}
                                  {req.verified ? " (verified)" : ""}. <span className="text-muted-foreground">{req.note}</span>
                                </span>
                              </li>
                            ))}
                          </ul>
                          <Button type="button" variant="outline" onClick={() => choose(option.workerProfileId, option.displayName)}>
                            Choose {option.displayName}
                          </Button>
                        </CardContent>
                      </Card>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {occurrenceCount > 1 ? (
              <section aria-labelledby={`${ids}-times`} className="space-y-3">
                <h3 id={`${ids}-times`} className="text-lg font-semibold">Each time you asked for</h3>
                <p className="text-sm text-muted-foreground">
                  Some workers can do only some of the times. You can mix workers if you want to.
                </p>
                <ul className="space-y-2">
                  {plan.occurrences.map((item) => (
                    <li key={item.occurrence.id} className="rounded-lg border p-3">
                      <p className="font-medium">{formatWhen(item.occurrence.startAt)}</p>
                      {item.options.length > 0 ? (
                        <ul className="mt-1 space-y-1 text-sm">
                          {item.options.map((o) => (
                            <li key={o.workerProfileId} className="flex flex-wrap items-center gap-2">
                              <span>
                                {o.displayName}
                                {o.atRequestedTime ? "" : `, can start ${formatWhen(o.proposedStartAt)}`}
                              </span>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  commitKey.current = null;
                                  setCommitState({ status: "idle" });
                                  setChosen({ workerProfileId: o.workerProfileId, displayName: o.displayName, occurrenceIds: [item.occurrence.id] });
                                }}
                              >
                                Choose {o.displayName} for this time only
                              </Button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-sm">No safe match for this time. <HumanLink /></p>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section aria-labelledby={`${ids}-backup-plan`} className="space-y-2">
              <h3 id={`${ids}-backup-plan`} className="text-lg font-semibold">If your worker cancels</h3>
              <p>{plan.backupPlan.explanation}</p>
            </section>

            {chosen ? (
              <Card variant="elevated">
                <CardContent className="space-y-4 pt-6">
                  <h3 className="text-lg font-semibold">Before anything is sent to {chosen.displayName}</h3>
                  <p>
                    Times: {chosen.occurrenceIds.length} ({choosableTimes.filter((t) => chosen.occurrenceIds.includes(t.occurrence.id)).map((t) => formatWhen(t.occurrence.startAt)).join("; ")}).
                  </p>
                  <fieldset className="space-y-2">
                    <legend className="font-medium">What will be shared with {chosen.displayName}</legend>
                    {SHARE_FIELDS.map((field) => (
                      <div key={field.key} className="flex items-center gap-3">
                        <input
                          id={`${ids}-share-${field.key}`}
                          type="checkbox"
                          className="size-5"
                          checked={shareFields.includes(field.key)}
                          onChange={(e) => {
                            commitKey.current = null;
                            setShareFields((all) => (e.target.checked ? [...all, field.key] : all.filter((k) => k !== field.key)));
                          }}
                        />
                        <label htmlFor={`${ids}-share-${field.key}`}>{field.label}</label>
                      </div>
                    ))}
                  </fieldset>
                  <ul className="list-disc space-y-1 pl-6 text-sm text-muted-foreground">
                    <li>Only the ticked items, only with this worker, only for this support.</li>
                    <li>Their access ends when the last shift ends.</li>
                    <li>The worker must accept. You can withdraw before they do.</li>
                    {plan.dataSource === "synthetic" ? (
                      <li>This is practice: nobody is contacted and no booking or payment is made.</li>
                    ) : (
                      <li>Nothing is booked until the worker accepts. No payment is made here.</li>
                    )}
                  </ul>
                  <div className="flex flex-wrap gap-3">
                    <Button type="button" loading={commitState.status === "sending"} disabled={commitState.status === "sending" || commitState.status === "done" || commitState.status === "withdrawn"} onClick={() => void confirmCommitment()}>
                      Send request to {chosen.displayName}
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => setChosen(null)}>
                      Not now
                    </Button>
                  </div>
                  {commitState.message ? (
                    <p role={commitState.status === "error" ? "alert" : "status"} className="rounded-lg border p-3">
                      {commitState.message}
                    </p>
                  ) : null}
                  {commitState.status === "done" && commitState.careRequestId ? (
                    <Button type="button" variant="outline" onClick={() => void withdraw()}>
                      Withdraw this request
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
            ) : null}

            <ul className="list-disc space-y-1 pl-6 text-sm text-muted-foreground">
              {plan.safeguards.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <p>
              Not sure about any of this? <HumanLink />.
            </p>
          </>
        ) : null}
      </div>
    </div>
  );
}

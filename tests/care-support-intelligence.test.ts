import { describe, expect, it } from "vitest";

import {
  analyseSupportReadiness,
  careSupportIntelligenceRequestSchema,
  resolveLinkedTransport,
} from "@/intelligence/care/support-intelligence-service";
import {
  applyWorkerHardFilters,
  dailyRotationSeed,
  orderWorkers,
  phraseMatches,
  windowCovers,
  type WorkerEvidence,
} from "@/intelligence/care/worker-filters";

const emptyRecords = {
  participantName: null,
  homeRegion: null,
  preferences: [],
  accessNeeds: [],
  safeguards: [],
  recentRequests: [],
  upcomingShifts: [],
};

const baseRequest = careSupportIntelligenceRequestSchema.parse({
  goal: "Attend my community appointment with reliable support.",
  supportContext: "community",
  // Monday 20 July 2026, 10:00 in Sydney (AEST, UTC+10).
  desiredStartAt: "2026-07-20T00:00:00.000Z",
  durationMinutes: 120,
  supportTypes: ["Appointment support"],
  communicationPreferences: ["Ask me directly"],
  accessRequirements: ["Power wheelchair clearance"],
  region: "Sydney, NSW",
  linkedTransportRequired: false,
  highIntensitySupportRequested: false,
  backupPreference: "participant_selects_each_time",
  includeExistingRecords: false,
});

function makeWorker(
  id: string,
  overrides: {
    displayName?: string;
    organisationId?: string;
    serviceTypes?: string[];
    languages?: string[];
    communicationCapabilities?: unknown;
    workerScreening?: string;
    highIntensity?: boolean;
    windows?: Array<{ dayOfWeek: string; startTime: string; endTime: string; timezone?: string }>;
  } = {},
): WorkerEvidence {
  return {
    workerProfileId: id,
    organisationId: overrides.organisationId ?? "org-1",
    organisationName: "Provider One",
    displayName: overrides.displayName ?? `Worker ${id}`,
    declaredCapabilities: {
      serviceTypes: overrides.serviceTypes ?? ["Appointment support"],
      serviceRegions: ["Sydney, NSW"],
      languages: overrides.languages ?? ["English"],
      communicationCapabilities: overrides.communicationCapabilities ?? ["AAC aware"],
      qualificationsSummary: "Certificate III",
    },
    recordedChecks: {
      workerProfileVerification: "verified",
      organisationVerification: "verified",
      workerScreening: overrides.workerScreening ?? "verified",
      workingWithChildren: "not_provided",
      firstAid: "verified",
      insurance: "verified",
      highIntensityCompetencyVerified: overrides.highIntensity ?? false,
    },
    verifiedTrustCredentials: [],
    availabilityWindows: (
      overrides.windows ?? [{ dayOfWeek: "MONDAY", startTime: "09:00", endTime: "17:00" }]
    ).map((window) => ({
      dayOfWeek: window.dayOfWeek,
      startTime: window.startTime,
      endTime: window.endTime,
      timezone: window.timezone ?? "Australia/Sydney",
      evidenceSource: "worker_availability_record",
    })),
    notices: ["This record is not a recommendation, assignment or guarantee."],
  } as unknown as WorkerEvidence;
}

function analyse(
  request: typeof baseRequest,
  workers: WorkerEvidence[],
  records: Partial<typeof emptyRecords> & { hiddenOrganisationIds?: string[] } = {},
) {
  return analyseSupportReadiness({
    request,
    records: { ...emptyRecords, ...records },
    capacity: { providers: [], workers },
    participantId: "participant-1",
    now: new Date("2026-07-01T00:00:00.000Z"),
  });
}

describe("Care and Support intelligence", () => {
  it("labels missing access information as unknown rather than no adjustment needed", () => {
    const request = { ...baseRequest, accessRequirements: [] };
    const result = analyse(request, []);

    const access = result.checks.find((item) => item.id === "access");
    expect(access?.status).toBe("unknown");
    expect(access?.ledger.known).toBe(false);
    expect(access?.explanation).toContain("unknown");
    expect(result.readiness).toBe("needs_information");
  });

  it("keeps accessible transport as a separate participant-confirmed dependency", () => {
    const request = { ...baseRequest, linkedTransportRequired: true };
    const result = analyse(request, []);

    const transport = result.checks.find((item) => item.id === "transport_dependency");
    expect(transport?.status).toBe("attention");
    expect(result.decisionsRequired).toContain(
      "Review and confirm a separate accessible transport arrangement.",
    );
  });

  it("requires human coordination when high-intensity competency evidence is absent", () => {
    const request = { ...baseRequest, highIntensitySupportRequested: true };
    const result = analyse(request, []);

    const competency = result.checks.find((item) => item.id === "high_intensity");
    expect(competency?.status).toBe("attention");
    expect(result.readiness).toBe("human_coordination_recommended");
    expect(result.decisionsRequired).toContain(
      "Ask a qualified coordinator to verify competency and support-plan requirements.",
    );
  });

  it("does not turn worker evidence into a ranking or assignment", () => {
    const result = analyse(baseRequest, [makeWorker("worker-1")]);

    const workerCheck = result.checks.find((item) => item.id === "worker_capability");
    expect(workerCheck?.status).toBe("confirmed");
    expect(workerCheck?.explanation).toContain("not an assignment or fit ranking");
    expect(result.safeguards).toContain("Worker order is a display choice, not a recommendation.");
  });
});

describe("Known, met, verified", () => {
  it("never calls a recorded need confirmed when nothing shows it is met", () => {
    const result = analyse(baseRequest, [makeWorker("worker-1")]);
    const access = result.checks.find((item) => item.id === "access");
    expect(access?.ledger).toEqual({ known: true, met: "unknown", evidence: "declared" });
    expect(access?.status).toBe("attention");

    const communication = result.checks.find((item) => item.id === "communication");
    expect(communication?.ledger.known).toBe(true);
    expect(communication?.ledger.met).toBe("unknown");
    expect(communication?.status).toBe("attention");
  });

  it("labels worker evidence as declared, never confirmed", () => {
    const result = analyse(baseRequest, [makeWorker("worker-1")]);
    const workers = result.checks.find((item) => item.id === "worker_capability");
    expect(workers?.ledger).toEqual({ known: true, met: "yes", evidence: "declared" });
  });
});

describe("Hard requirements", () => {
  it("leaves out workers missing an essential communication need and keeps the requirement", () => {
    const request = {
      ...baseRequest,
      communicationPreferences: ["Auslan"],
      communicationEssential: true,
    };
    const result = analyse(request, [makeWorker("worker-1")]);

    expect(result.readiness).toBe("no_safe_match");
    expect(result.supportBrief.essentialCommunication).toEqual(["Auslan"]);
    expect(result.hardRequirements.excludedCounts.communication_not_listed).toBe(1);
    const communication = result.checks.find((item) => item.id === "communication");
    expect(communication?.ledger.met).toBe("no");
    expect(result.workerEvidence).toHaveLength(0);
    expect(result.decisionsRequired.some((item) => item.includes("talk to a person"))).toBe(true);
  });

  it("matches essential communication needs by phrase, not exact wording", () => {
    expect(phraseMatches("AAC", ["AAC aware"])).toBe(true);
    expect(phraseMatches("Auslan", ["AAC aware"])).toBe(false);
    const request = {
      ...baseRequest,
      communicationPreferences: ["AAC"],
      communicationEssential: true,
    };
    const result = analyse(request, [makeWorker("worker-1")]);
    expect(result.evidenceSummary.workersMeetingHardRequirements).toBe(1);
  });

  it("leaves out workers not available for the whole requested period", () => {
    // Monday 20 July 2026, 16:30 to 17:30 in Sydney: past a 17:00 window close.
    const request = { ...baseRequest, desiredStartAt: "2026-07-20T06:30:00.000Z", durationMinutes: 60 };
    const result = analyse(request, [makeWorker("worker-1")]);

    expect(result.hardRequirements.excludedCounts.not_available_at_requested_time).toBe(1);
    expect(result.checks.find((item) => item.id === "timing")?.ledger.met).toBe("no");
    expect(result.readiness).toBe("no_safe_match");
  });

  it("never claims no safe match from a search that did not finish", () => {
    const request = {
      ...baseRequest,
      communicationPreferences: ["Auslan"],
      communicationEssential: true,
    };
    const result = analyseSupportReadiness({
      request,
      records: emptyRecords,
      capacity: {
        providers: [],
        workers: [makeWorker("worker-1")],
        coverage: { workers: { checked: 500, complete: false } },
      },
      participantId: "participant-1",
      now: new Date("2026-07-01T00:00:00.000Z"),
    });

    expect(result.readiness).not.toBe("no_safe_match");
    expect(result.readiness).toBe("needs_information");
    const coverage = result.checks.find((item) => item.id === "search_coverage");
    expect(coverage?.status).toBe("unknown");
    expect(coverage?.explanation).toContain("the first 500 worker records");
    const communication = result.checks.find((item) => item.id === "communication");
    expect(communication?.ledger.met).toBe("unknown");
    expect(communication?.explanation).toContain("None of the worker records checked");
    expect(result.checks.find((item) => item.id === "worker_capability")?.ledger.met).toBe("unknown");
    expect(result.searchCoverage.workers).toEqual({ checked: 500, complete: false });
  });

  it("requires verified worker screening", () => {
    const result = analyse(baseRequest, [makeWorker("worker-1", { workerScreening: "pending_review" })]);
    expect(result.hardRequirements.excludedCounts.screening_not_verified).toBe(1);
    expect(result.readiness).toBe("no_safe_match");
  });

  it("applies the participant's hidden providers", () => {
    const result = analyse(baseRequest, [makeWorker("worker-1", { organisationId: "org-hidden" })], {
      hiddenOrganisationIds: ["org-hidden"],
    });
    expect(result.hardRequirements.excludedCounts.hidden_provider).toBe(1);
    expect(result.checks.find((item) => item.id === "exclusions")?.status).toBe("confirmed");
  });

  it("requires every listed language and every requested support activity", () => {
    const languages = analyse({ ...baseRequest, languages: ["Vietnamese"] }, [makeWorker("worker-1")]);
    expect(languages.hardRequirements.excludedCounts.language_not_listed).toBe(1);

    const services = analyse(
      { ...baseRequest, supportTypes: ["Appointment support", "Personal care"] },
      [makeWorker("worker-1")],
    );
    expect(services.hardRequirements.excludedCounts.service_not_offered).toBe(1);
  });

  it("reads availability windows in their own time zone", () => {
    const window = { dayOfWeek: "MONDAY", startTime: "09:00", endTime: "17:00", timezone: "Australia/Sydney" };
    expect(windowCovers(window, "2026-07-20T00:00:00.000Z", 120)).toBe(true);
    expect(windowCovers(window, "2026-07-20T06:30:00.000Z", 60)).toBe(false);
    // Daylight saving (UTC+11): 23:00 UTC Sunday 8 November is 10:00 Monday 9 November in Sydney.
    expect(windowCovers(window, "2026-11-08T23:00:00.000Z", 60)).toBe(true);
    // In Perth (UTC+8) the same instant is 07:00 Monday, before that window opens at 09:00.
    expect(windowCovers({ ...window, timezone: "Australia/Perth" }, "2026-11-08T23:00:00.000Z", 60)).toBe(false);
  });

  it("never applies hard filters when the participant did not mark needs essential", () => {
    const filtered = applyWorkerHardFilters([makeWorker("worker-1")], {
      serviceTypes: [],
      essentialCommunication: [],
      languages: [],
      highIntensityRequired: false,
      hiddenOrganisationIds: [],
      desiredStartAt: null,
      durationMinutes: null,
    });
    expect(filtered.passed).toHaveLength(1);
    expect(filtered.timeChecked).toBe(false);
  });
});

describe("Fair ordering and consent-first defaults", () => {
  const names = ["Aaron", "Bella", "Chen", "Dana", "Eli", "Fatima", "Georgia", "Hiro", "Isla", "Jack"];
  const workers = names.map((name, index) => makeWorker(`w-${index}`, { displayName: name }));

  it("rotates by a daily seed instead of alphabetical order", () => {
    const seed = dailyRotationSeed("participant-1", new Date("2026-07-01T00:00:00.000Z"));
    const first = orderWorkers(workers, "rotate", seed).workers.map((worker) => worker.displayName);
    const again = orderWorkers(workers, "rotate", seed).workers.map((worker) => worker.displayName);
    const nextDay = orderWorkers(
      workers,
      "rotate",
      dailyRotationSeed("participant-1", new Date("2026-07-02T00:00:00.000Z")),
    ).workers.map((worker) => worker.displayName);

    expect(first).toEqual(again);
    expect(first).not.toEqual(names);
    expect(nextDay).not.toEqual(first);
    expect([...first].sort()).toEqual(names);
  });

  it("uses A to Z only when the participant chooses it, and says so", () => {
    const ordered = orderWorkers([...workers].reverse(), "name", "seed");
    expect(ordered.workers.map((worker) => worker.displayName)).toEqual(names);
    expect(ordered.ordering.explanation).toContain("because you chose that order");
  });

  it("defaults to no record reading, fair rotation and an open transport question", () => {
    const parsed = careSupportIntelligenceRequestSchema.parse({ goal: "Get to my appointment" });
    expect(parsed.includeExistingRecords).toBe(false);
    expect(parsed.workerOrder).toBe("rotate");
    expect(parsed.communicationEssential).toBe(false);
    expect(resolveLinkedTransport(parsed)).toBe("not_sure");

    const result = analyse({ ...baseRequest, linkedTransport: undefined, linkedTransportRequired: undefined }, []);
    const transport = result.checks.find((item) => item.id === "transport_dependency");
    expect(transport?.status).toBe("unknown");
    expect(result.decisionsRequired).toContain("Say whether this support needs accessible transport.");
  });
});

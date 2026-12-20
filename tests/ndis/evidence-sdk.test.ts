import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyFreshness,
  createBlockedNdiaAdapter,
  createNdisEvidenceSdk,
  parseCsv,
  parseTransitionalRegisterCsv,
  recordedRegisterCheckEvidence,
  requireConsent,
  screeningEvidence,
  transitionalRegisterEvidence,
  type NdisEvidence,
} from "@/lib/ndis/sdk";
import { lookupRegulatoryEvidence } from "@/lib/support-intelligence/regulatory/gateway";

const NOW = new Date("2026-12-19T00:00:00.000Z");
const CONSENT = { consentId: "consent-1" };
const DEV = { NODE_ENV: "test" };

const fixtures = {
  demo_alex: {
    observedAt: "2026-12-18T22:00:00.000Z",
    planType: "pace" as const,
    goals: ["Go out with friends on Fridays"],
    budgets: { "0104": { allocatedAUD: 12000, remainingAUD: 4000 } },
  },
};

describe("NDIA ports", () => {
  // Freshness is measured against the clock, so pin it: the fixtures are dated
  // 18 December 2026 and budget evidence goes stale after one day.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("answers unknown and sends nothing while NDIA access is not granted", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const sdk = createNdisEvidenceSdk({ env: DEV });

    const plan = await sdk.ndia.getPlanType({ participantId: "p1", consent: CONSENT });
    const budget = await sdk.ndia.getCategoryBudget({
      participantId: "p1",
      consent: CONSENT,
      supportCategoryCode: "0104",
    });
    const product = await sdk.ndia.getProduct("01_011_0107_1_1");

    for (const evidence of [plan, budget, product]) {
      expect(evidence.state).toBe("unknown");
      expect(evidence.value).toBeNull();
      expect(evidence.note).toContain("no approved NDIA API access");
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reads no participant data without stored consent", async () => {
    const synthetic = requireConsent(
      createNdisEvidenceSdk({ env: DEV, synthetic: { participants: fixtures } }).ndia,
    );
    const goals = await synthetic.getPlanGoals({ participantId: "demo_alex", consent: null });
    expect(goals.state).toBe("unknown");
    expect(goals.note).toContain("No stored consent");
  });

  it("serves synthetic fixtures only for demo ids, flagged as synthetic and declared", async () => {
    const sdk = createNdisEvidenceSdk({ env: DEV, synthetic: { participants: fixtures } });
    const budget = await sdk.ndia.getCategoryBudget({
      participantId: "demo_alex",
      consent: CONSENT,
      supportCategoryCode: "0104",
    });
    expect(budget).toMatchObject({
      state: "declared",
      synthetic: true,
      consentId: "consent-1",
      value: { allocatedAUD: 12000, remainingAUD: 4000, managedBy: "plan_managed" },
    });
    const real = await sdk.ndia.getPlanType({ participantId: "alex", consent: CONSENT });
    expect(real.state).toBe("unknown");
  });

  it("ignores synthetic fixtures in production", async () => {
    const sdk = createNdisEvidenceSdk({
      env: { NODE_ENV: "production" },
      synthetic: { participants: fixtures },
    });
    const plan = await sdk.ndia.getPlanType({ participantId: "demo_alex", consent: CONSENT });
    expect(plan.state).toBe("unknown");
    expect(plan.synthetic).toBe(false);
  });

  it("marks old evidence stale", () => {
    const evidence: NdisEvidence<string> = {
      source: "ndia_budget",
      value: "x",
      state: "confirmed",
      observedAt: "2026-12-10T00:00:00.000Z",
      consentId: null,
      synthetic: false,
      note: "Read.",
    };
    expect(applyFreshness(evidence, NOW).state).toBe("stale");
    expect(createBlockedNdiaAdapter(DEV)).toBeDefined();
  });
});

describe("Commission register evidence", () => {
  const csv = [
    "Organisation ABN,Application submission date,Progress of application,Progress of application change date,Registration group,Registration group status,Registration group status removed date",
    '51824753556,2026-09-01,Ongoing,2026-10-02,0115,Submitted,',
    '51824753556,2026-09-01,Ongoing,2026-10-02,0138,"Approved",',
    "12345678901,2026-09-01,Ongoing,2026-10-02,0115,Submitted,",
    "53004085616,2026-08-01,Refused,2026-11-20,0115,Removed,2026-11-20",
  ].join("\r\n");

  it("parses quoted CSV with CRLF line ends", () => {
    expect(parseCsv('a,"b, c","d ""e"""\r\n1,2,3')).toEqual([
      ["a", "b, c", 'd "e"'],
      ["1", "2", "3"],
    ]);
  });

  it("reads the Part 3 file by column and keeps the lines it skipped", () => {
    const file = parseTransitionalRegisterCsv(csv, {
      list: "supported_independent_living",
      downloadedAt: "2026-12-18T00:00:00.000Z",
    });
    expect(file.rows).toHaveLength(3);
    expect(file.skippedLines).toEqual([4]);
    expect(file.rows[1]).toMatchObject({ registrationGroup: "0138", groupStatus: "Approved" });
  });

  it("dates evidence from the download and goes stale after a week", () => {
    const fresh = parseTransitionalRegisterCsv(csv, {
      list: "supported_independent_living",
      downloadedAt: "2026-12-18T00:00:00.000Z",
    });
    const evidence = transitionalRegisterEvidence(fresh, "51 824 753 556", NOW);
    expect(evidence.state).toBe("confirmed");
    expect(evidence.value?.groups.map((group) => group.registrationGroup)).toEqual(["0115", "0138"]);

    const old = { ...fresh, downloadedAt: "2026-12-01T00:00:00.000Z" };
    expect(transitionalRegisterEvidence(old, "51824753556", NOW).state).toBe("stale");
    expect(transitionalRegisterEvidence(fresh, "33102417032", NOW).state).toBe("unknown");
  });

  it("needs a named person for a main-register check", () => {
    expect(recordedRegisterCheckEvidence(null, NOW).state).toBe("unknown");
    const check = recordedRegisterCheckEvidence(
      { abn: "51824753556", status: "Approved", checkedAt: "2026-12-15T00:00:00.000Z", checkedBy: "staff-1" },
      NOW,
    );
    expect(check.state).toBe("confirmed");
    expect(check.value).not.toHaveProperty("checkedBy");
  });
});

describe("Worker screening evidence", () => {
  it("confirms only a recorded portal check", () => {
    expect(
      screeningEvidence(
        { portalCheck: { outcome: "cleared", checkedAt: "2026-12-10T00:00:00.000Z", checkedBy: "staff-1" } },
        NOW,
      ).state,
    ).toBe("confirmed");
    expect(screeningEvidence({ recordedStatus: "verified" }, NOW).state).toBe("declared");
    expect(screeningEvidence({ recordedStatus: "pending_review" }, NOW).state).toBe("unknown");
    expect(
      screeningEvidence(
        {
          portalCheck: {
            outcome: "cleared",
            checkedAt: "2026-12-10T00:00:00.000Z",
            checkedBy: "staff-1",
            expiresOn: "2026-12-01",
          },
        },
        NOW,
      ).state,
    ).toBe("stale");
  });
});

describe("Support Intelligence register check with SDK evidence", () => {
  const FLAGS = [
    "MAPABLE_SUPPORT_INTEL_ENABLED",
    "MAPABLE_SUPPORT_INTEL_KILL_SWITCH",
    "MAPABLE_SUPPORT_INTEL_REG_GATEWAY_ENABLED",
  ];
  beforeEach(() => {
    process.env.MAPABLE_SUPPORT_INTEL_ENABLED = "true";
    process.env.MAPABLE_SUPPORT_INTEL_KILL_SWITCH = "false";
    process.env.MAPABLE_SUPPORT_INTEL_REG_GATEWAY_ENABLED = "true";
  });
  afterEach(() => {
    for (const key of FLAGS) delete process.env[key];
  });

  it("uses a dated register check instead of unknown", async () => {
    const result = await lookupRegulatoryEvidence({
      abn: "33102417032",
      registerEvidence: recordedRegisterCheckEvidence({
        abn: "33102417032",
        status: "Approved",
        checkedAt: new Date().toISOString(),
        checkedBy: "staff-1",
      }),
    });
    if (!result.ok) throw new Error("gateway disabled");
    expect(result.registration).toBe("confirmed");
    expect(result.humanReviewRequired).toBe(false);
  });

  it("sends a revoked provider to human review", async () => {
    const result = await lookupRegulatoryEvidence({
      abn: "53004085616",
      registerEvidence: recordedRegisterCheckEvidence({
        abn: "53004085616",
        status: "Revoked",
        checkedAt: new Date().toISOString(),
        checkedBy: "staff-1",
      }),
    });
    if (!result.ok) throw new Error("gateway disabled");
    expect(result.registration).toBe("conflict");
    expect(result.humanReviewReasons).toContain("regulatory_conflict");
  });
});

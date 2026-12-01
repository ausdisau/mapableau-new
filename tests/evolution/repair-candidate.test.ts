import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const findingFindFirst = vi.fn();
const findingFindUnique = vi.fn();
const findingUpdate = vi.fn();
const repairCreate = vi.fn();
const controlFindUnique = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    evolutionFinding: {
      findFirst: (...a: unknown[]) => findingFindFirst(...a),
      findUnique: (...a: unknown[]) => findingFindUnique(...a),
      update: (...a: unknown[]) => findingUpdate(...a),
    },
    evolutionRepairRun: {
      create: (...a: unknown[]) => repairCreate(...a),
    },
    evolutionControlState: {
      findUnique: (...a: unknown[]) => controlFindUnique(...a),
    },
  },
}));

describe("Evolution repair candidate", () => {
  const env = { ...process.env };

  beforeEach(() => {
    process.env = {
      ...env,
      MAPABLE_EVOLUTION_ENABLED: "true",
      MAPABLE_EVOLUTION_PAUSED: "false",
      MAPABLE_EVOLUTION_REPAIR_ENABLED: "true",
      MAPABLE_EVOLUTION_AUTONOMOUS_RELEASE: "false",
      MAPABLE_EVOLUTION_REPAIR_BUDGET_UNITS: "100",
    };
    findingFindFirst.mockReset();
    findingFindUnique.mockReset();
    findingUpdate.mockReset();
    repairCreate.mockReset();
    controlFindUnique.mockReset();
    controlFindUnique.mockResolvedValue({ id: "singleton", paused: false });
    repairCreate.mockImplementation(async ({ data }: { data: { id?: string } }) => ({
      id: "run_1",
      ...data,
    }));
    findingUpdate.mockResolvedValue({});
    vi.resetModules();
  });

  afterEach(() => {
    process.env = { ...env };
  });

  it("no-ops when overlapping PRs exist", async () => {
    const { prepareEvolutionRepairCandidate } = await import(
      "@/lib/evolution/repair/candidate"
    );
    const result = await prepareEvolutionRepairCandidate({
      overlappingPrUrls: ["https://github.com/ausdisau/mapableau-new/pull/1"],
    });
    expect(result.status).toBe("skipped");
    expect(result.denialReason).toBe("duplicate_or_overlapping_work");
  });

  it("refuses protected file proposals", async () => {
    findingFindFirst.mockResolvedValue({
      id: "find_1",
      status: "verified",
      highImpact: false,
      title: "Search bug",
      summary: "summary",
      uncertaintyScore: 0.2,
      evidenceJson: {},
      hypotheses: [{ id: "h1" }],
      reports: [{ id: "r1" }],
    });
    const { prepareEvolutionRepairCandidate } = await import(
      "@/lib/evolution/repair/candidate"
    );
    const result = await prepareEvolutionRepairCandidate({
      proposedFilePaths: ["lib/auth/roles.ts"],
    });
    expect(result.status).toBe("denied");
    expect(result.denialReason).toBe("protected_or_out_of_scope_paths");
  });

  it("does not report success without evidence", async () => {
    findingFindFirst.mockResolvedValue({
      id: "find_2",
      status: "verified",
      highImpact: false,
      title: "Search bug",
      summary: "summary",
      uncertaintyScore: 0.2,
      evidenceJson: {},
      hypotheses: [],
      reports: [],
    });
    const { prepareEvolutionRepairCandidate } = await import(
      "@/lib/evolution/repair/candidate"
    );
    const result = await prepareEvolutionRepairCandidate({});
    expect(result.status).toBe("denied");
    expect(result.denialReason).toBe("insufficient_evidence");
  });

  it("prepares draft when eligible", async () => {
    findingFindFirst.mockResolvedValue({
      id: "find_3",
      status: "verified",
      highImpact: false,
      title: "Search bug",
      summary: "summary",
      uncertaintyScore: 0.2,
      evidenceJson: { total: 12 },
      hypotheses: [{ id: "h1" }],
      reports: [{ id: "r1" }],
    });
    const { prepareEvolutionRepairCandidate } = await import(
      "@/lib/evolution/repair/candidate"
    );
    const result = await prepareEvolutionRepairCandidate({
      proposedFilePaths: ["lib/search/apply-interpretation.ts"],
    });
    expect(result.status).toBe("draft_prepared");
    expect(result.branchName).toContain("evolution/search-");
    expect(findingUpdate).toHaveBeenCalled();
  });
});

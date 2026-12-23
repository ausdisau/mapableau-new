/**
 * GitHub Actions entrypoint for Evolution repair candidate preparation.
 * Creates a ledger row / dry-run draft packet. Does not merge or deploy.
 */

import { prepareEvolutionRepairCandidate } from "../../lib/evolution/repair/candidate";

async function main() {
  const findingId = process.env.EVOLUTION_FINDING_ID || undefined;
  const dryRun = (process.env.EVOLUTION_DRY_RUN ?? "true") !== "false";

  const result = await prepareEvolutionRepairCandidate({
    findingId,
    // Overlap checks are expected to be supplied by a richer GH API step later.
    overlappingPrUrls: [],
    existingIssueUrls: [],
    createDraftPr: dryRun
      ? undefined
      : async ({ branchName, title }) => {
          // Placeholder: real implementation would use gh/Cursor CLI.
          // Kept inert unless secrets and dry_run=false are explicitly set.
          console.log("Would create draft PR", { branchName, title });
          return null;
        },
  });

  console.log(JSON.stringify(result, null, 2));
  if (result.status === "denied" || result.status === "budget_exhausted") {
    process.exitCode = 0; // bounded refusal is success for the workflow
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

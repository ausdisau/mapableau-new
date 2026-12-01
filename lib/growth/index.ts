export { growthFlagsConfig } from "@/lib/growth/config/flags";
export {
  resolveMarketingProvider,
  describeProviderResolution,
} from "@/lib/growth/providers/factory";
export { runGrowthDailyIngest } from "@/lib/growth/ingestion/daily-ingest";
export { runGrowthWeeklyBrief } from "@/lib/growth/intelligence/weekly-brief";
export { runGrowthSeoAudit } from "@/lib/growth/evolution/seo-repair";
export { runSyntheticGrowthLoop } from "@/lib/growth/services/synthetic-loop";
export { getGrowthDashboardStatus } from "@/lib/growth/services/status";

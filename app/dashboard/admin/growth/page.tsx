import { GrowthDashboardClient } from "@/components/growth/GrowthDashboardClient";
import { requireAdmin } from "@/lib/auth/guards";
import { getGrowthDashboardStatus } from "@/lib/growth/services/status";

export default async function GrowthAdminPage() {
  await requireAdmin();
  const status = await getGrowthDashboardStatus();

  return <GrowthDashboardClient initialStatus={status} />;
}

import { AgentsDashboardClient } from "@/components/agent-runtime/AgentsDashboardClient";
import { getAgentRuntimeDashboardStatus } from "@/lib/agent-runtime/status";
import { requireAdmin } from "@/lib/auth/guards";

export default async function AgentsAdminPage() {
  await requireAdmin();
  const status = getAgentRuntimeDashboardStatus();
  return <AgentsDashboardClient initialStatus={status} />;
}

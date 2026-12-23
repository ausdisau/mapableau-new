import Link from "next/link";

import { AgentsDashboardClient } from "@/components/agent-runtime/AgentsDashboardClient";
import { getAgentRuntimeDashboardStatus } from "@/lib/agent-runtime/status";
import { requireAdmin } from "@/lib/auth/guards";

/**
 * Compat view — canonical unified control centre is `/admin/ai/agents` (AD One).
 */
export default async function AgentsAdminPage() {
  await requireAdmin();
  const status = getAgentRuntimeDashboardStatus();
  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div
        className="rounded border border-dashed p-3 text-sm"
        role="note"
      >
        <p>
          This dashboard is a compatibility surface for Agent Runtime callers.
          The unified AD One control centre (CareOS agents + orchestration) is
          at{" "}
          <Link
            className="font-medium underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
            href="/admin/ai/agents"
          >
            /admin/ai/agents
          </Link>
          . Growth brand/draft ops remain at{" "}
          <Link
            className="font-medium underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
            href="/dashboard/admin/growth"
          >
            /dashboard/admin/growth
          </Link>
          .
        </p>
      </div>
      <AgentsDashboardClient initialStatus={status} />
    </div>
  );
}

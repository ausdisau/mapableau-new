import { requireAdminOpsAccess } from "@/lib/auth/guards";

import { EvolutionDashboard } from "./EvolutionDashboard";

export default async function EvolutionAdminPage() {
  await requireAdminOpsAccess();
  return <EvolutionDashboard />;
}

import { AdminNav } from "@/components/layout/AdminNav";
import { AuthenticatedRoleAppShell } from "@/components/layout/AuthenticatedRoleAppShell";
import { requireAdmin } from "@/lib/auth/guards";

export const dynamic = "force-dynamic";

export default async function GrowthAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireAdmin();

  return (
    <AuthenticatedRoleAppShell
      user={user}
      headerTitle="Growth Engine"
      secondaryNav={<AdminNav />}
    >
      {children}
    </AuthenticatedRoleAppShell>
  );
}

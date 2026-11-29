import { Suspense } from "react";

import LoginAccessClient from "./LoginAccessClient";

export const dynamic = "force-dynamic";

export default function LoginAccessPage() {
  return (
    <Suspense
      fallback={
        <p className="p-6 text-center text-sm text-muted-foreground">
          Checking access…
        </p>
      }
    >
      <LoginAccessClient />
    </Suspense>
  );
}

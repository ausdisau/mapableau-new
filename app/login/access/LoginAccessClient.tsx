"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { AuthAlert } from "@/components/auth/AuthAlert";
import { AuthFormCard } from "@/components/auth/AuthFormCard";
import {
  parseLoginAccessIntent,
  type LoginAccessIntent,
} from "@/lib/auth/access-intent";
import { redirectAfterAuth } from "@/lib/auth/auth-flow";

type ResolveResponse = {
  allowed?: boolean;
  redirectTo?: string;
  error?: string | null;
};

export default function LoginAccessClient() {
  const searchParams = useSearchParams();
  const intent = parseLoginAccessIntent(searchParams.get("intent"));
  const callbackUrl = searchParams.get("callbackUrl");
  const [error, setError] = useState<string | null>(
    intent ? null : "Missing or invalid access intent.",
  );
  const [recoveryPath, setRecoveryPath] = useState("/dashboard");
  const [isWorking, setIsWorking] = useState(Boolean(intent));

  useEffect(() => {
    if (!intent) return;

    let cancelled = false;

    async function resolve(intentValue: LoginAccessIntent) {
      try {
        const params = new URLSearchParams({ intent: intentValue });
        if (callbackUrl) params.set("callbackUrl", callbackUrl);
        const response = await fetch(
          `/api/auth/access-intent?${params.toString()}`,
          { cache: "no-store" },
        );
        const data = (await response.json()) as ResolveResponse;

        if (cancelled) return;

        if (!response.ok) {
          setError(data.error || "Could not verify access.");
          setIsWorking(false);
          return;
        }

        if (data.allowed && data.redirectTo) {
          redirectAfterAuth(data.redirectTo);
          return;
        }

        // Do not sign out on a bare GET — that would let any link force logout.
        setError(
          data.error ||
            "Your account cannot open that dashboard. Choose a different role on the login page.",
        );
        setRecoveryPath(data.redirectTo || "/dashboard");
        setIsWorking(false);
      } catch {
        if (!cancelled) {
          setError("Could not verify access. Please try signing in again.");
          setIsWorking(false);
        }
      }
    }

    void resolve(intent);

    return () => {
      cancelled = true;
    };
  }, [intent, callbackUrl]);

  return (
    <AuthFormCard
      title="Checking access"
      description="Matching your account to the dashboard you selected."
      footer={
        <>
          <Link
            href="/login"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Back to sign in
          </Link>
        </>
      }
    >
      {isWorking ? (
        <p className="text-sm text-muted-foreground">Please wait…</p>
      ) : null}
      {error ? (
        <div className="flex flex-col gap-3">
          <AuthAlert variant="error">{error}</AuthAlert>
          <Link
            href={recoveryPath}
            className="inline-flex h-11 w-full items-center justify-center rounded-md bg-primary px-8 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Continue to your dashboard
          </Link>
          <Link
            href="/login"
            className="inline-flex h-11 w-full items-center justify-center rounded-md border border-input px-8 text-sm font-medium transition-colors hover:bg-accent"
          >
            Choose a different role
          </Link>
        </div>
      ) : null}
    </AuthFormCard>
  );
}

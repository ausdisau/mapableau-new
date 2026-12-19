"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { CareCheckForm } from "@/components/intelligence/care-check/CareCheckForm";
import { CareCheckResult } from "@/components/intelligence/care-check/CareCheckResult";
import type {
  CareCheckRequest,
  CareCheckResult as Result,
} from "@/components/intelligence/care-check/types";

type Failure = { message: string; signIn: boolean };

/**
 * The care check: a participant-led readiness check for a support request.
 * It shows what is known, met and backed by evidence, and never assigns or
 * ranks anyone. `titleLevel` 1 is for its own page; 2 when it sits in a page.
 */
export function CareSupportIntelligencePanel({
  titleLevel = 2,
}: {
  titleLevel?: 1 | 2;
}) {
  const id = useId();
  const pathname = usePathname();
  const verdictRef = useRef<HTMLHeadingElement>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [status, setStatus] = useState("");

  useEffect(() => {
    if (result) verdictRef.current?.focus();
  }, [result]);

  async function check(request: CareCheckRequest) {
    setLoading(true);
    setFailure(null);
    setResult(null);
    setStatus("Checking your request.");
    try {
      const response = await fetch("/api/intelligence/care-support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        setFailure({
          message:
            "Sign in to check a request. You will need to fill in the form again after signing in.",
          signIn: true,
        });
        setStatus("");
        return;
      }
      if (!response.ok) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : "We couldn't check your request just now.",
        );
      }
      setResult(data as Result);
      setStatus("Your care check is ready.");
    } catch (caught) {
      setFailure({
        message:
          caught instanceof Error
            ? caught.message
            : "We couldn't check your request just now.",
        signIn: false,
      });
      setStatus("");
    } finally {
      setLoading(false);
    }
  }

  const Title = `h${titleLevel}` as "h1" | "h2";
  const resultLevel = (titleLevel + 1) as 2 | 3;

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-8">
      <header className="max-w-3xl space-y-3">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
          Care and Support Intelligence
        </p>
        <Title
          id={`${id}-title`}
          className="font-heading text-4xl font-bold leading-tight text-foreground md:text-5xl"
        >
          Check a support request before anything is booked
        </Title>
        <p className="care-ledger-readable text-lg leading-relaxed text-foreground/85">
          Tell us what you need. We check what is known, what is met and what
          backs it up, and show you plainly. We never pick a worker for you, and
          we never lower what you asked for.
        </p>
      </header>

      <CareCheckForm
        onSubmit={(request) => void check(request)}
        loading={loading}
      />

      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>

      {failure ? (
        <div
          role="alert"
          className="care-ledger-readable rounded-xl border-2 border-destructive bg-card p-5 text-foreground"
        >
          <p className="font-bold">{failure.message}</p>
          {failure.signIn ? (
            <Link
              href={`/login?callbackUrl=${encodeURIComponent(pathname || "/care/check")}`}
              className="mt-2 inline-flex min-h-11 items-center font-bold text-primary underline underline-offset-4"
            >
              Sign in
            </Link>
          ) : null}
        </div>
      ) : null}

      <div aria-busy={loading}>
        {result ? (
          <CareCheckResult
            ref={verdictRef}
            result={result}
            headingLevel={resultLevel}
            idPrefix={`${id}-result`}
          />
        ) : null}
      </div>
    </section>
  );
}

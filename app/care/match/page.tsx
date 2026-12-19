import type { Metadata } from "next";
import Link from "next/link";

import { CareMatchPlanner } from "@/components/care/matching/CareMatchPlanner";
import { getCareMatchingConfig } from "@/lib/config/care-matching";

export const metadata: Metadata = {
  title: "Find support that fits you | MapAble Care",
  description:
    "Set what matters to you and see care workers who meet every essential, or a clear no safe match with the reasons.",
};

export const dynamic = "force-dynamic";

export default function CareMatchPage() {
  const config = getCareMatchingConfig();

  if (!config.enabled) {
    return (
      <div className="space-y-4">
        <h1 className="font-heading text-2xl font-bold">Find support that fits you</h1>
        <p className="text-muted-foreground">
          This tool is not switched on yet. You can still request care with the standard form,
          or talk to a person.
        </p>
        <ul className="space-y-2 text-primary">
          <li>
            <Link href="/care/request" className="underline">
              Request care
            </Link>
          </li>
          <li>
            <Link href="/contact" className="underline">
              Talk to a person
            </Link>
          </li>
        </ul>
      </div>
    );
  }

  return <CareMatchPlanner />;
}

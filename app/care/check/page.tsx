import type { Metadata } from "next";

import { CareSupportIntelligencePanel } from "@/components/intelligence/CareSupportIntelligencePanel";

export const metadata: Metadata = {
  title: "Check a support request | MapAble Care",
  description:
    "See what is known, what is met and what backs it up before any support is booked. MapAble never picks a worker for you or lowers what you asked for.",
};

export default function CareCheckPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 md:py-14">
      <CareSupportIntelligencePanel titleLevel={1} />
    </div>
  );
}

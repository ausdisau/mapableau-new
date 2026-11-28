import Link from "next/link";
import type { ReactNode } from "react";

import { MapAbleCareMarketingShell } from "@/components/marketing/MapAbleCareMarketingShell";

export default function StatisticsLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <MapAbleCareMarketingShell>
      <div className="mx-auto max-w-5xl px-5 py-8 text-[#0C1833] sm:py-12">
        <nav
          aria-label="Statistics navigation"
          className="mb-6 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-[#005B7F] underline"
        >
          <Link href="/accessibility-map">Accessibility map</Link>
          <Link href="/accessibility-map/statistics">
            Western Sydney Census
          </Link>
          <Link href="/accessibility-map/statistics/catalogue">
            ABS dataset catalogue
          </Link>
        </nav>
        {children}
        <footer className="mt-9 border-t border-slate-200 pt-5 text-sm text-slate-700">
          Australian Bureau of Statistics data · © Commonwealth of Australia ·{" "}
          <a
            className="underline"
            href="https://creativecommons.org/licenses/by/4.0/"
          >
            CC BY 4.0
          </a>
        </footer>
      </div>
    </MapAbleCareMarketingShell>
  );
}

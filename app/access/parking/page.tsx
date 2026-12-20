import Link from "next/link";

import { getParkingCatalogue } from "@/lib/access/parking/catalogue";
import { sourceCountsByCentre } from "@/lib/access/parking/inventory";

import centres from "./centres.json";
import { officialLinks } from "./official-sources";
import { ParkingObservations } from "./ParkingObservations";

export const metadata = {
  title: "Accessible parking | MapAble Access",
  description: "Find published accessible parking locations and check separately attributed availability.",
};

type SearchParams = Promise<{ centre?: string | string[]; q?: string | string[]; page?: string | string[] }>;
const PER_PAGE = 20;
const button = "inline-flex min-h-11 items-center rounded-lg bg-[#005B7F] px-4 py-2 font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005B7F]";
const field = "min-h-11 w-full rounded-lg border border-slate-500 bg-white px-3 py-2 text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005B7F]";
const link = "font-semibold text-[#005B7F] underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";
const areaTimeZones: Record<string, string> = {
  NSW: "Australia/Sydney", VIC: "Australia/Melbourne", QLD: "Australia/Brisbane", SA: "Australia/Adelaide",
  WA: "Australia/Perth", TAS: "Australia/Hobart", NT: "Australia/Darwin", ACT: "Australia/Canberra",
};

function displayDate(value: string | null | undefined, timeZone: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return null;
  return new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeZone }).format(new Date(value));
}

function optionLabel(centre: (typeof centres)[number]) {
  return `${centre.name} (${centre.jurisdiction}) · ${sourceCountsByCentre[centre.id] ? "inventory" : officialLinks[centre.id]?.length ? "official link" : "no source linked"}`;
}

export default async function ParkingPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const requestedCentre = typeof params.centre === "string" ? params.centre : "sydney";
  const selected = centres.find((centre) => centre.id === requestedCentre) ?? centres.find(({ id }) => id === "sydney")!;
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 160) : "";
  const requestedPage = typeof params.page === "string" && /^\d{1,4}$/.test(params.page)
    ? Math.max(1, Number(params.page))
    : 1;
  const catalogue = await getParkingCatalogue({ centre: selected.id, q: query, limit: PER_PAGE, offset: (requestedPage - 1) * PER_PAGE });
  const numPages = Math.max(1, Math.ceil(catalogue.total / PER_PAGE));
  const links = officialLinks[selected.id] ?? [];
  const timeZone = areaTimeZones[selected.jurisdiction] ?? "Australia/Sydney";
  const asOf = Date.now();

  function pageHref(page: number) {
    return "/access/parking?" + new URLSearchParams({ centre: selected.id, q: query, page: String(page) });
  }

  return (
    <section className="mx-auto max-w-6xl space-y-6 px-4 py-8 text-slate-950">
      <Link className={link} href="/access">Back to MapAble Access</Link>
      <header className="space-y-2">
        <h1 className="mapable-display text-3xl font-black sm:text-4xl">Find accessible parking</h1>
        <p className="max-w-3xl text-slate-700">
          Choose an Australian city or regional centre. Council records show where parking is mapped.
          Operator readings and community observations appear separately when available.
        </p>
      </header>

      <form action="/access/parking" method="get" className="grid items-end gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 md:grid-cols-[1.25fr_1fr_auto]">
        <div>
          <label htmlFor="parking-centre" className="mb-1 block font-semibold">City or regional centre</label>
          <select id="parking-centre" name="centre" defaultValue={selected.id} className={field}>
            <optgroup label="Capital cities">
              {centres.filter((centre) => centre.capital).map((centre) => (
                <option key={centre.id} value={centre.id}>{optionLabel(centre)}</option>
              ))}
            </optgroup>
            <optgroup label="Regional centres">
              {centres.filter((centre) => !centre.capital).map((centre) => (
                <option key={centre.id} value={centre.id}>{optionLabel(centre)}</option>
              ))}
            </optgroup>
          </select>
        </div>
        <div>
          <label htmlFor="parking-search" className="mb-1 block font-semibold">Street, suburb or location</label>
          <input id="parking-search" name="q" type="search" maxLength={160} defaultValue={query} className={field} />
        </div>
        <button type="submit" className={button}>Search parking</button>
      </form>

      <section aria-labelledby="parking-results">
        <h2 id="parking-results" className="text-2xl font-bold">{selected.name}</h2>
        <p className="mt-1 text-sm text-slate-700">
          {sourceCountsByCentre[selected.id]
            ? `${catalogue.total} matching ${catalogue.total === 1 ? "record" : "records"} from published inventory. Coverage is limited to the listed publishers’ areas.`
            : "MapAble has no imported parking inventory for this centre yet. Accessible spaces may still exist in the area."}
        </p>
        {catalogue.communityReportingEnabled && !catalogue.communityReportsReadable ? (
          <p className="mt-2 text-sm text-slate-700">Community observations are temporarily unavailable.</p>
        ) : null}
        {links.length ? (
          <ul className="mt-4 grid gap-3 lg:grid-cols-3">
            {links.map((source) => (
              <li key={source.href} className="rounded-xl border border-slate-300 p-4">
                <a href={source.href} className={link}>{source.label}</a>
                {source.kind === "live_portal" ? <p className="mt-1 text-xs font-semibold text-slate-700">Official live portal · Opens the provider’s website</p> : null}
                <p className="mt-1 text-sm text-slate-700">{source.detail}</p>
              </li>
            ))}
          </ul>
        ) : null}

        {catalogue.sites.length ? (
          <ul className="mt-4 grid gap-4">
            {catalogue.sites.map((site) => {
              const source = catalogue.sources.find(({ key }) => key === site.sourceKey);
              const audit = displayDate(site.auditDate, timeZone);
              const retrieved = displayDate(source?.retrievedAt, timeZone);
              const directions = "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(`${site.lat},${site.lon}`);
              return (
                <li key={site.id} className="rounded-xl border border-slate-300 p-4 sm:p-5">
                  <h3 className="text-lg font-bold">{site.name}</h3>
                  <p className="mb-3 text-sm text-slate-700">
                    {[site.suburb, site.spaces == null ? "Bay count not supplied" : `${site.spaces} mapped ${site.spaces === 1 ? "space" : "spaces"}`, audit && `Audited ${audit}`].filter(Boolean).join(" · ")}
                  </p>
                  <ParkingObservations siteId={site.id} operator={site.operatorAvailability} community={site.communityReport} reportingEnabled={catalogue.communityReportingEnabled && catalogue.communityReportsReadable} timeZone={timeZone} asOf={asOf} />
                  <details className="mt-3 text-sm text-slate-700">
                    <summary className="min-h-11 cursor-pointer py-2 font-semibold text-[#005B7F]">Recorded access details</summary>
                    <p>Confirm transfer space, kerb access and a step-free route to your destination. Check signs on arrival.</p>
                    {site.details ? <p className="mt-2 whitespace-pre-line">{site.details}</p> : null}
                    {source ? (
                      <p className="mt-2">
                        <a className={link} href={source.portal}>{source.publisher}</a>
                        {retrieved ? ` · Snapshot retrieved ${retrieved}` : null}
                        {source.license ? <> · <a className={link} href={source.license}>Licence</a></> : null}
                        {source.attribution ? <> · {source.attribution}</> : null}
                      </p>
                    ) : null}
                  </details>
                  <a className={`mt-1 inline-flex min-h-11 items-center ${link}`} href={directions}>Open mapped location in Google Maps</a>
                </li>
              );
            })}
          </ul>
        ) : sourceCountsByCentre[selected.id] ? (
          <p className="mt-4 text-slate-700">
            {catalogue.total ? "That results page does not exist." : "No records match this search."}{" "}
            <Link href={pageHref(1)} className={link} replace>Go to first page</Link>
            {query ? <> · <Link href={"/access/parking?" + new URLSearchParams({ centre: selected.id })} className={link}>Clear search</Link></> : null}
          </p>
        ) : null}
        {numPages > 1 ? (
          <nav aria-label="Parking results pages" className="mt-4 flex flex-wrap items-center gap-3 text-sm">
            {requestedPage > 1 ? <Link className={button} href={pageHref(Math.min(requestedPage - 1, numPages))}>Previous page</Link> : null}
            <span>{requestedPage <= numPages ? `Page ${requestedPage} of ${numPages}` : `${numPages} results pages`}</span>
            {requestedPage < numPages ? <Link className={button} href={pageHref(requestedPage + 1)}>Next page</Link> : null}
          </nav>
        ) : null}
      </section>
      <p className="text-sm text-slate-700">
        Centre names use <a className={link} href="https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs/edition-3-july-2021-june-2026/significant-urban-areas-urban-centres-and-localities-section-state/significant-urban-areas">ABS Significant Urban Areas (2021)</a>.
        A centre name does not imply complete parking coverage.
      </p>
    </section>
  );
}

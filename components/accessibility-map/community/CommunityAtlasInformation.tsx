import type { AtlasContext } from "@/lib/access/community-infrastructure/atlas-context";
import type { AtlasGeographyAssociation } from "@/lib/access/community-infrastructure/atlas-types";
import { mapableInteractiveFocusRing } from "@/lib/marketing/mapable-care-tokens";

import { communityDateLabel } from "./presentation";

const linkClass = `inline-flex min-h-11 items-center rounded-lg font-semibold text-[#005B7F] underline underline-offset-4 ${mapableInteractiveFocusRing}`;

export function CommunityAtlasInformation({
  context,
  areaLabel,
  loading,
}: {
  context?: AtlasContext;
  areaLabel: string;
  loading: boolean;
}) {
  return (
    <section
      aria-labelledby="community-atlas-title"
      className="rounded-2xl border border-slate-200 p-5 text-sm leading-6"
    >
      <h2 id="community-atlas-title" className="font-bold">
        Regional data atlas
      </h2>
      <p className="mt-2 text-slate-600">
        Explore ABS regional statistics using 2021 statistical areas.
      </p>
      {loading ? (
        <p className="mt-2 text-slate-600">Loading regional links…</p>
      ) : !context ? (
        <p className="mt-2 text-slate-600">
          Statistical area information is unavailable. Regional context does not
          change the source facility records.
        </p>
      ) : (
        <details className="mt-2">
          <summary
            className={`min-h-11 cursor-pointer rounded-lg py-3 font-semibold ${mapableInteractiveFocusRing}`}
          >
            View ABS areas and sources
          </summary>
          <p className="text-slate-600">
            Counts cover the whole {areaLabel} study window before filters. They
            count mapped records within each 2021 statistical area, not all
            facilities in that area.
          </p>
          <ul className="mt-3 divide-y divide-slate-200">
            {context.statisticalAreas.map((area) => (
              <li key={area.code} className="py-3 first:pt-0">
                <h3 className="font-semibold">{area.name}</h3>
                <p className="text-slate-600">
                  ABS LGA 2021 · Code {area.code} · {area.featureCount} mapped
                  record{area.featureCount === 1 ? "" : "s"}
                </p>
                <a href={area.dataByRegionUrl} className={linkClass}>
                  {area.name} regional statistics on ABS
                </a>
              </li>
            ))}
          </ul>
          {context.statisticalAreas.length === 0 ? (
            <p className="mt-2 text-slate-600">
              No definite statistical area matches are available for this
              window.
            </p>
          ) : null}
          {context.ambiguousFeatureCount > 0 ||
          context.unmatchedFeatureCount > 0 ||
          context.notJoinedFeatureCount > 0 ? (
            <ul className="mt-2 text-slate-600">
              {context.ambiguousFeatureCount > 0 ? (
                <li>
                  Ambiguous statistical area matches:{" "}
                  {context.ambiguousFeatureCount}
                </li>
              ) : null}
              {context.unmatchedFeatureCount > 0 ? (
                <li>
                  No statistical area match: {context.unmatchedFeatureCount}
                </li>
              ) : null}
              {context.notJoinedFeatureCount > 0 ? (
                <li>
                  Statistical area not joined: {context.notJoinedFeatureCount}
                </li>
              ) : null}
            </ul>
          ) : null}
          <p className="mt-3 text-slate-600">
            These statistical areas can differ from current NSW council
            boundaries. They do not establish facility ownership or physical
            access. Regional statistics open on the ABS website; demographic
            values have not been imported here.
          </p>
          <p className="mt-2 text-slate-600">
            Links open the current ABS Data by Region service. Check its
            geography and reference period before comparing statistics.
          </p>
          <h3 className="mt-4 font-semibold">Geography source</h3>
          <a href={context.boundarySource.url} className={linkClass}>
            {context.boundarySource.name}
          </a>
          <p className="text-slate-600">
            Geography vintage: {context.boundarySource.geographyVintage}
            <br />
            Boundary data retrieved:{" "}
            {communityDateLabel(context.boundarySource.retrievedAt)}
          </p>
          <a href={context.boundarySource.licenceUrl} className={linkClass}>
            ABS boundary licence: {context.boundarySource.licence}
          </a>
          <p className="text-slate-600">{context.boundarySource.attribution}</p>
        </details>
      )}
    </section>
  );
}

/** Placed inside the card's evidence <dl>; it is not an access attribute. */
export function AtlasGeographyEvidence({
  association,
}: {
  association?: AtlasGeographyAssociation;
}) {
  if (!association) return null;
  return (
    <div>
      <dt className="font-semibold">
        Statistical area at marker (ABS LGA 2021)
      </dt>
      <dd>
        {association.status === "matched" &&
        association.matches.length === 1 ? (
          <a
            href={association.matches[0].dataByRegionUrl}
            className={linkClass}
          >
            {association.matches[0].name} · {association.matches[0].code}
          </a>
        ) : association.status === "ambiguous" ? (
          "Ambiguous boundary match"
        ) : (
          "No definite match"
        )}
        <p className="text-slate-600">
          Statistical context for the marker location; current council
          jurisdiction is recorded separately.
        </p>
      </dd>
    </div>
  );
}

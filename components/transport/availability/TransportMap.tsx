"use client";

/**
 * The map around the destination, and a list with the same information.
 *
 * The drawn map is for people who find a picture useful. Everything on it is
 * also in the list, which is the one to use with a keyboard, a screen reader,
 * a switch or at large text sizes. The map is drawn here from MapAble's data:
 * no map tiles, no third-party service and no device location.
 */
import { useId, useMemo, useState } from "react";

import { cn } from "@/app/lib/utils";
import { EvidenceMark } from "@/components/care/evidence/EvidenceMarks";
import { Button } from "@/components/ui/button";
import { formatDistance } from "@/lib/transport/availability/geo";
import {
  MAP_LAYERS,
  MAP_LAYER_WORDS,
  WALKING_RINGS_M,
  ageFeature,
  searchFeatures,
  sortByDistance,
  type FeatureLayerId,
  type TransportMapFeature,
  type TransportMapLayerId,
  type TransportMapModel,
} from "@/lib/transport/availability/map-model";
import { activeMapRenderer } from "@/lib/transport/availability/map-renderers";
import { formatSydneyClock } from "@/lib/transport/availability/sydney-clock";

import {
  AVAILABILITY_INK,
  AvailabilityGlyphShapes,
  AvailabilityMark,
} from "./AvailabilityMark";
import { useNow } from "./use-now";

/** View widths as a share of the first view; index 1 is the first view. */
const ZOOMS = [4, 2, 1, 0.5, 0.25, 0.125] as const;
const START_ZOOM = 2;

const HELP =
  "care-ledger-readable text-[0.9375rem] leading-relaxed text-muted-foreground";

/** Letters on markers, so layers differ by shape and text, not colour. */
const MARKER_TEXT: Record<FeatureLayerId, string> = {
  destination: "",
  accessible_parking: "P",
  car_parks: "P",
  drop_off: "D",
  toilets: "WC",
  step_free: "S",
};

const LEGEND_SHAPE: Record<FeatureLayerId, string> = {
  destination: "Dark pin",
  accessible_parking: "Filled square, P",
  car_parks: "Outlined square, P",
  drop_off: "Outlined circle, D",
  toilets: "Filled circle, WC",
  step_free: "Triangle, S",
};

/** "centred 300 m north and 150 m east of where you're going". */
function describeCentre(centre: { east: number; north: number }): string {
  const parts = [
    centre.north === 0
      ? null
      : `${formatDistance(Math.abs(centre.north))} ${centre.north > 0 ? "north" : "south"}`,
    centre.east === 0
      ? null
      : `${formatDistance(Math.abs(centre.east))} ${centre.east > 0 ? "east" : "west"}`,
  ].filter(Boolean);
  return parts.length === 0
    ? "centred on where you're going"
    : `centred ${parts.join(" and ")} of where you're going`;
}

function niceScale(width: number): number {
  const target = width / 4;
  const steps = [50, 100, 200, 250, 500, 1000, 2000, 2500];
  return steps.reduce((best, step) =>
    Math.abs(step - target) < Math.abs(best - target) ? step : best,
  );
}

type Placed = TransportMapFeature & { x: number; y: number };

/**
 * Places that share a spot (a venue's bays and its drop-off, say) are fanned
 * out a little on screen so each can be seen and clicked. Positions in the
 * list stay exact.
 */
function fanOut(features: TransportMapFeature[], spread: number): Placed[] {
  const groups = new Map<string, TransportMapFeature[]>();
  for (const feature of features) {
    const key = `${feature.east},${feature.north}`;
    groups.set(key, [...(groups.get(key) ?? []), feature]);
  }
  const placed: Placed[] = [];
  for (const group of groups.values()) {
    const anchor = group.find((feature) => feature.layer === "destination");
    const others = group.filter((feature) => feature !== anchor);
    if (anchor) placed.push({ ...anchor, x: anchor.east, y: -anchor.north });
    const fanned = others.length > 1 || Boolean(anchor);
    others.forEach((feature, index) => {
      const angle = (2 * Math.PI * index) / others.length - Math.PI / 2;
      const radius = fanned ? spread : 0;
      placed.push({
        ...feature,
        x: feature.east + radius * Math.cos(angle),
        y: -feature.north + radius * Math.sin(angle),
      });
    });
  }
  return placed;
}

function Marker({
  feature,
  size,
  selected,
  dimmed,
  onSelect,
}: {
  feature: Placed;
  size: number;
  selected: boolean;
  dimmed: boolean;
  onSelect: () => void;
}) {
  const { x, y } = feature;
  const s = size;
  const text = MARKER_TEXT[feature.layer];
  const label = (fill: string) =>
    text ? (
      <text
        x={x}
        y={y}
        dy="0.36em"
        textAnchor="middle"
        className={cn("font-bold", fill)}
        style={{ fontSize: s * (text.length > 1 ? 0.95 : 1.25) }}
      >
        {text}
      </text>
    ) : null;
  let body;
  switch (feature.layer) {
    case "destination":
      body = (
        <>
          <path
            d={`M${x} ${y + s * 1.7} L${x - s * 1.05} ${y - s * 0.2} A${s * 1.25} ${s * 1.25} 0 1 1 ${x + s * 1.05} ${y - s * 0.2} Z`}
            className="fill-foreground stroke-background"
            strokeWidth={s * 0.18}
          />
          <circle
            cx={x}
            cy={y - s * 0.6}
            r={s * 0.5}
            className="fill-background"
          />
        </>
      );
      break;
    case "accessible_parking":
      body = (
        <>
          <rect
            x={x - s}
            y={y - s}
            width={s * 2}
            height={s * 2}
            rx={s * 0.35}
            className="fill-primary stroke-background"
            strokeWidth={s * 0.15}
          />
          {label("fill-primary-foreground")}
        </>
      );
      break;
    case "car_parks":
      body = (
        <>
          <rect
            x={x - s}
            y={y - s}
            width={s * 2}
            height={s * 2}
            rx={s * 0.35}
            className="fill-card stroke-foreground"
            strokeWidth={s * 0.18}
          />
          {label("fill-foreground")}
        </>
      );
      break;
    case "drop_off":
      body = (
        <>
          <circle
            cx={x}
            cy={y}
            r={s}
            className="fill-card stroke-primary"
            strokeWidth={s * 0.22}
          />
          {label("fill-primary")}
        </>
      );
      break;
    case "toilets":
      body = (
        <>
          <circle
            cx={x}
            cy={y}
            r={s}
            className="fill-primary stroke-background"
            strokeWidth={s * 0.15}
          />
          {label("fill-primary-foreground")}
        </>
      );
      break;
    case "step_free":
      body = (
        <>
          <path
            d={`M${x} ${y - s * 1.15} L${x + s * 1.15} ${y + s * 0.85} L${x - s * 1.15} ${y + s * 0.85} Z`}
            className="fill-card stroke-foreground"
            strokeWidth={s * 0.18}
            strokeLinejoin="round"
          />
          <text
            x={x}
            y={y + s * 0.35}
            textAnchor="middle"
            className="fill-foreground font-bold"
            style={{ fontSize: s * 0.95 }}
          >
            S
          </text>
        </>
      );
      break;
  }
  return (
    <g
      data-feature={feature.id}
      // A marker hidden from the list by a search can't be chosen either.
      onClick={dimmed ? undefined : onSelect}
      className={cn(dimmed ? "opacity-25" : "cursor-pointer")}
    >
      {selected ? (
        <circle
          cx={x}
          cy={y}
          r={s * 2}
          fill="none"
          className="stroke-accent"
          strokeWidth={s * 0.45}
        />
      ) : null}
      {body}
      {feature.availability ? (
        <g
          transform={`translate(${x + s * 0.55} ${y - s * 1.9}) scale(${s / 11})`}
          className={AVAILABILITY_INK[feature.availability]}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
        >
          <rect
            x="1.5"
            y="5.5"
            width="19"
            height="11"
            rx="3"
            className="fill-card"
            stroke="none"
          />
          <AvailabilityGlyphShapes state={feature.availability} />
        </g>
      ) : null}
    </g>
  );
}

function FeatureFacts({ feature }: { feature: TransportMapFeature }) {
  return (
    <div className="space-y-2">
      <p className="text-[0.9375rem] leading-relaxed text-foreground/85">
        {feature.detail}
      </p>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {feature.availability ? (
          <AvailabilityMark state={feature.availability} />
        ) : null}
        <EvidenceMark evidence={feature.evidence} />
      </div>
      <p className="text-xs text-muted-foreground">
        {feature.source}
        {feature.observedAt
          ? ` · reading at ${formatSydneyClock(feature.observedAt)}`
          : ""}
      </p>
    </div>
  );
}

export function TransportMap({
  model,
  destinationName,
  headingId,
}: {
  model: TransportMapModel;
  destinationName: string;
  headingId: string;
}) {
  const id = useId();
  const renderer = activeMapRenderer();
  const [zoom, setZoom] = useState<number>(START_ZOOM);
  const [centre, setCentre] = useState({ east: 0, north: 0 });
  const [hidden, setHidden] = useState<Set<TransportMapLayerId>>(new Set());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<"distance" | "name">("distance");
  const [announcement, setAnnouncement] = useState("");

  // Live readings age on screen, as on the car park board.
  const now = useNow();
  const features = useMemo(
    () => model.features.map((feature) => ageFeature(feature, now)),
    [model.features, now],
  );

  const half = model.extentMetres * ZOOMS[zoom]!;
  const markerSize = half * 0.042;

  const layersPresent = useMemo(() => {
    const present = new Set<TransportMapLayerId>(["walking_rings"]);
    for (const feature of features) present.add(feature.layer);
    return MAP_LAYERS.filter((layer) => present.has(layer));
  }, [features]);

  const visible = features.filter((feature) => !hidden.has(feature.layer));
  const matches = new Set(searchFeatures(visible, query).map((f) => f.id));
  const listed = (
    order === "distance"
      ? sortByDistance(visible)
      : [...visible].sort((a, b) => a.name.localeCompare(b.name))
  ).filter((feature) => matches.has(feature.id));
  const placed = fanOut(visible, markerSize * 2.3);
  const selected =
    features.find((feature) => feature.id === selectedId) ?? null;
  const outside = visible.filter(
    (feature) =>
      Math.abs(feature.east - centre.east) > half ||
      Math.abs(feature.north - centre.north) > half,
  ).length;
  const scale = niceScale(half * 2);

  function view(nextZoom: number, nextCentre = centre, say?: string) {
    setZoom(nextZoom);
    setCentre(nextCentre);
    const across = model.extentMetres * ZOOMS[nextZoom]! * 2;
    // The position makes each announcement differ, so every move is read out.
    setAnnouncement(
      `${say ?? "Map moved."} Showing about ${formatDistance(across)} across, ${describeCentre(nextCentre)}.`,
    );
  }

  function pan(dEast: number, dNorth: number, direction: string) {
    const step = half * 0.5;
    view(
      zoom,
      { east: centre.east + dEast * step, north: centre.north + dNorth * step },
      `Moved ${direction}.`,
    );
  }

  function select(feature: TransportMapFeature, recentre: boolean) {
    setSelectedId(feature.id);
    if (recentre) {
      view(
        zoom,
        { east: feature.east, north: feature.north },
        `Showing ${feature.name} on the map.`,
      );
    } else {
      setAnnouncement(`Selected ${feature.name}.`);
    }
  }

  function toggleLayer(layer: TransportMapLayerId) {
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(layer)) next.delete(layer);
      else next.add(layer);
      return next;
    });
  }

  const controls = "min-h-11 min-w-11 px-3 text-base font-bold";

  return (
    <section aria-labelledby={headingId} className="space-y-5">
      <div className="space-y-2">
        <h3
          id={headingId}
          className="font-heading text-2xl font-bold text-foreground"
        >
          Around {destinationName}
        </h3>
        <p className={HELP}>
          {renderer.note} The list below the map has everything the map shows.
        </p>
      </div>

      <fieldset className="space-y-3">
        <legend className="text-base font-bold text-foreground">
          Show on the map and in the list
        </legend>
        <div className="flex flex-wrap gap-3">
          {layersPresent.map((layer) => (
            <label
              key={layer}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border-2 border-border bg-card px-3 has-[:checked]:border-primary has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-accent/40"
            >
              <input
                type="checkbox"
                className="size-5 accent-[hsl(var(--primary))]"
                checked={!hidden.has(layer)}
                onChange={() => toggleLayer(layer)}
              />
              <span className="text-sm font-bold text-foreground">
                {MAP_LAYER_WORDS[layer]}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="space-y-3">
          <div className="relative overflow-hidden rounded-[calc(var(--radius)+8px)] border-2 border-border bg-muted/40">
            <svg
              role="img"
              aria-labelledby={`${id}-map-title`}
              viewBox={`${centre.east - half} ${-centre.north - half} ${half * 2} ${half * 2}`}
              className="block aspect-square max-h-[34rem] w-full touch-manipulation"
            >
              <title id={`${id}-map-title`}>
                {`Drawn map of ${visible.length} ${visible.length === 1 ? "place" : "places"} around ${destinationName}. The list after the map has the same places.`}
              </title>
              {!hidden.has("walking_rings")
                ? WALKING_RINGS_M.map((ring) => (
                    <g key={ring}>
                      <circle
                        cx={0}
                        cy={0}
                        r={ring}
                        fill="none"
                        className="stroke-muted-foreground"
                        strokeOpacity={0.55}
                        strokeWidth={half * 0.004}
                        strokeDasharray={`${half * 0.015} ${half * 0.012}`}
                      />
                      <text
                        x={0}
                        y={-ring - half * 0.012}
                        textAnchor="middle"
                        className="fill-muted-foreground font-bold"
                        style={{ fontSize: half * 0.03 }}
                      >
                        {formatDistance(ring)}
                      </text>
                    </g>
                  ))
                : null}
              {placed.map((feature) => (
                <Marker
                  key={feature.id}
                  feature={feature}
                  size={markerSize}
                  selected={feature.id === selectedId}
                  dimmed={!matches.has(feature.id)}
                  onSelect={() => select(feature, false)}
                />
              ))}
              <g aria-hidden="true">
                <text
                  x={centre.east + half * 0.9}
                  y={-centre.north - half * 0.82}
                  textAnchor="middle"
                  className="fill-foreground font-bold"
                  style={{ fontSize: half * 0.055 }}
                >
                  N
                </text>
                <path
                  d={`M${centre.east + half * 0.9} ${-centre.north - half * 0.95} l${half * 0.025} ${half * 0.05} h${-half * 0.05} Z`}
                  className="fill-foreground"
                />
                <line
                  x1={centre.east - half * 0.92}
                  x2={centre.east - half * 0.92 + scale}
                  y1={-centre.north + half * 0.9}
                  y2={-centre.north + half * 0.9}
                  className="stroke-foreground"
                  strokeWidth={half * 0.012}
                />
                <text
                  x={centre.east - half * 0.92}
                  y={-centre.north + half * 0.86}
                  className="fill-foreground font-bold"
                  style={{ fontSize: half * 0.035 }}
                >
                  {formatDistance(scale)}
                </text>
              </g>
            </svg>
          </div>

          <div
            role="group"
            aria-label="Map view"
            className="flex flex-wrap items-center gap-2"
          >
            <Button
              type="button"
              variant="outline"
              className={controls}
              onClick={() => view(zoom + 1, centre, "Zoomed in.")}
              disabled={zoom >= ZOOMS.length - 1}
            >
              Zoom in
            </Button>
            <Button
              type="button"
              variant="outline"
              className={controls}
              onClick={() => view(zoom - 1, centre, "Zoomed out.")}
              disabled={zoom <= 0}
            >
              Zoom out
            </Button>
            <Button
              type="button"
              variant="outline"
              className={controls}
              onClick={() => pan(0, 1, "north")}
            >
              North
            </Button>
            <Button
              type="button"
              variant="outline"
              className={controls}
              onClick={() => pan(0, -1, "south")}
            >
              South
            </Button>
            <Button
              type="button"
              variant="outline"
              className={controls}
              onClick={() => pan(1, 0, "east")}
            >
              East
            </Button>
            <Button
              type="button"
              variant="outline"
              className={controls}
              onClick={() => pan(-1, 0, "west")}
            >
              West
            </Button>
            <Button
              type="button"
              variant="outline"
              className={controls}
              onClick={() =>
                view(
                  START_ZOOM,
                  { east: 0, north: 0 },
                  "Back to the first view.",
                )
              }
            >
              Reset view
            </Button>
          </div>
          {outside > 0 ? (
            <p className={HELP}>
              {outside} {outside === 1 ? "place is" : "places are"} outside this
              view. Zoom out, or use &ldquo;Show on map&rdquo; in the list.
            </p>
          ) : null}
          <p role="status" aria-live="polite" className="sr-only">
            {announcement}
          </p>

          <details className="rounded-xl border border-border bg-card p-4">
            <summary className="min-h-11 cursor-pointer content-center font-bold text-foreground marker:text-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/50">
              Map key
            </summary>
            <ul className="care-ledger-readable mt-3 space-y-1 text-sm text-foreground">
              {layersPresent
                .filter(
                  (layer): layer is FeatureLayerId => layer !== "walking_rings",
                )
                .map((layer) => (
                  <li key={layer}>
                    <span className="font-bold">{MAP_LAYER_WORDS[layer]}:</span>{" "}
                    {LEGEND_SHAPE[layer]}
                  </li>
                ))}
              <li>
                <span className="font-bold">Small gauge above a marker:</span>{" "}
                its availability, as in the list.
              </li>
              <li>
                <span className="font-bold">Dashed rings:</span> straight-line
                distance from where you&apos;re going, not the walking route.
              </li>
            </ul>
          </details>
        </div>

        <div className="space-y-4">
          <div className="rounded-[calc(var(--radius)+8px)] border-2 border-primary bg-card p-5">
            {selected ? (
              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
                  {MAP_LAYER_WORDS[selected.layer]}
                  {selected.distanceMetres > 0
                    ? ` · ${formatDistance(selected.distanceMetres)} away`
                    : ""}
                </p>
                <p className="font-heading text-xl font-bold text-foreground">
                  {selected.name}
                </p>
                <FeatureFacts feature={selected} />
              </div>
            ) : (
              <p className={HELP}>
                Choose a marker, or &ldquo;Show on map&rdquo; in the list, to
                see what is known about a place here.
              </p>
            )}
          </div>

          {model.notShown.length > 0 ? (
            <div className="rounded-xl border border-border bg-card p-5">
              <p className="font-bold text-foreground">Not on this map</p>
              <ul className="care-ledger-readable mt-2 list-disc space-y-1.5 pl-5 text-sm text-foreground/85">
                {model.notShown.map((item) => (
                  <li key={item.label}>
                    <span className="font-bold text-foreground">
                      {item.label}:
                    </span>{" "}
                    {item.reason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>

      <section aria-labelledby={`${id}-list`} className="space-y-3">
        <h4
          id={`${id}-list`}
          className="font-heading text-xl font-bold text-foreground"
        >
          Places on the map, as a list
        </h4>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="space-y-1 sm:flex-1">
            <label
              htmlFor={`${id}-find`}
              className="block text-sm font-bold text-foreground"
            >
              Find a place in the list
            </label>
            <input
              id={`${id}-find`}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              autoComplete="off"
              className="min-h-12 w-full rounded-xl border-2 border-input bg-background px-4 text-base text-foreground outline-none focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-accent/40"
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor={`${id}-order`}
              className="block text-sm font-bold text-foreground"
            >
              Order
            </label>
            <select
              id={`${id}-order`}
              value={order}
              onChange={(event) =>
                setOrder(event.target.value as "distance" | "name")
              }
              className="min-h-12 rounded-xl border-2 border-input bg-background px-3 text-base text-foreground outline-none focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-accent/40"
            >
              <option value="distance">Nearest first</option>
              <option value="name">A to Z</option>
            </select>
          </div>
        </div>
        <p className={HELP} aria-live="polite">
          {listed.length} of {visible.length}{" "}
          {visible.length === 1 ? "place" : "places"} shown.
        </p>
        {listed.length === 0 ? (
          <p className={HELP}>
            Nothing matches. Clear the search, or turn a layer back on.
          </p>
        ) : (
          <ul className="care-ledger-readable m-0 list-none divide-y divide-border rounded-xl border border-border bg-card p-0">
            {listed.map((feature) => (
              <li
                key={feature.id}
                className={cn(
                  "grid gap-3 px-5 py-4 md:grid-cols-[minmax(0,1fr)_auto]",
                  feature.id === selectedId && "bg-primary/5",
                )}
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    {MAP_LAYER_WORDS[feature.layer]}
                    {feature.distanceMetres > 0
                      ? ` · ${formatDistance(feature.distanceMetres)} away`
                      : " · here"}
                  </p>
                  <p className="font-bold text-foreground">{feature.name}</p>
                  <FeatureFacts feature={feature} />
                </div>
                <div className="self-start">
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    aria-label={`Show on map: ${feature.name}, ${MAP_LAYER_WORDS[feature.layer]}`}
                    onClick={() => select(feature, true)}
                  >
                    Show on map
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}

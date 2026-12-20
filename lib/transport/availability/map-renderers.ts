/**
 * Ways to draw the transport map. Only the drawn map is on: it is drawn in the
 * browser from MapAble's own data, with no map tiles and no device location.
 *
 * A street-map renderer (the in-repo MapLibre component) is listed but off: it
 * would load tiles from a third-party map service and would need the
 * destination's coordinates sent to the browser. Switching it on needs the
 * owner's approval; it is not a flag to flip.
 */
export type MapRendererId = "drawn" | "street_map";

export type MapRendererInfo = {
  id: MapRendererId;
  label: string;
  enabled: boolean;
  /** Whether it would contact a service outside MapAble. */
  usesNetwork: boolean;
  note: string;
};

export const MAP_RENDERERS: readonly MapRendererInfo[] = [
  {
    id: "drawn",
    label: "Drawn map",
    enabled: true,
    usesNetwork: false,
    note: "Drawn from MapAble's data. Distances are to scale; streets and paths aren't drawn.",
  },
  {
    id: "street_map",
    label: "Street map",
    enabled: false,
    usesNetwork: true,
    note: "Would load street tiles from a third-party map service. Off until the owner approves it.",
  },
];

export function activeMapRenderer(): MapRendererInfo {
  const renderer = MAP_RENDERERS.find((candidate) => candidate.enabled);
  if (!renderer) throw new Error("No map renderer is enabled.");
  return renderer;
}

/** Explicit server-side gate for the read-only ACIS pilot. */
export type AcisPilotActor = Readonly<{ id: string; primaryRole: string }>;

export function isAcisPilotEnabled(flag: string | undefined): boolean {
  return flag === "true";
}

export function mayViewAcisPilot(input: {
  flag: string | undefined;
  operatorIds: string | undefined;
  actor: AcisPilotActor | null;
}): boolean {
  if (!isAcisPilotEnabled(input.flag) || !input.actor) return false;
  if (input.actor.primaryRole !== "mapable_admin" || !input.actor.id) return false;
  const ids = (input.operatorIds ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id.length > 0 && id !== "*");
  return ids.includes(input.actor.id);
}

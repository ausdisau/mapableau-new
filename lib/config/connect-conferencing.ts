/**
 * MapAble Connect Conferencing feature flags — fail-closed by default.
 */

function envFlag(name: string, defaultEnabled = false): boolean {
  const raw = process.env[name];
  if (raw === undefined) return defaultEnabled;
  return raw === "true";
}

export const CONNECT_CONFERENCING_FLAG = "MAPABLE_CONNECT_CONFERENCING_ENABLED";

export const connectConferencingConfig = {
  /** Master switch for Connect Conferencing sandbox and APIs. */
  get enabled(): boolean {
    return envFlag(CONNECT_CONFERENCING_FLAG, false);
  },
};

export function isConnectConferencingEnabled(): boolean {
  return connectConferencingConfig.enabled;
}

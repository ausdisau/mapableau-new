function enabled(name: string) {
  return process.env[name] === "true";
}

/**
 * Geographic service openings + two-way provider scheduling.
 * Default off. Requires MAPABLE_DEVELOPER_PLATFORM_ENABLED for partner API.
 */
export const serviceOpeningsConfig = {
  enabled: enabled("MAPABLE_SERVICE_OPENINGS_ENABLED"),
  holdTtlMinutes: Number(process.env.MAPABLE_OPENING_HOLD_TTL_MINUTES ?? "15"),
  defaultTimezone: "Australia/Sydney" as const,
} as const;

export function assertServiceOpeningsEnabled() {
  if (!serviceOpeningsConfig.enabled) {
    throw new Error("SERVICE_OPENINGS_DISABLED");
  }
}

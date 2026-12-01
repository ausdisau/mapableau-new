import { checkIpRateLimit, getClientIp } from "@/lib/api/ip-rate-limit";

/**
 * Process-local rate limits for Connect Conferencing sensitive mutations.
 * Not multi-instance safe — see docs/operations/RATE_LIMITING.md.
 */
export function allowConnectMutation(request: Request, bucket: string): boolean {
  const ip = getClientIp(request);
  return checkIpRateLimit(`connect:${bucket}:${ip}`, {
    windowMs: 60_000,
    max: 30,
  });
}

export function allowConnectTokenMint(request: Request): boolean {
  const ip = getClientIp(request);
  return checkIpRateLimit(`connect:token:${ip}`, {
    windowMs: 60_000,
    max: 20,
  });
}

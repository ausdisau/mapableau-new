import type { RuntimeLifecycleState } from "@/lib/ai/platform/orchestration/types";

const TRANSITIONS: Record<RuntimeLifecycleState, RuntimeLifecycleState[]> = {
  dormant: ["activating", "paused", "cancelled"],
  activating: ["running", "failed", "cancelled", "paused"],
  running: ["waiting", "dormant", "failed", "cancelled", "paused"],
  waiting: ["activating", "dormant", "failed", "cancelled", "paused"],
  paused: ["dormant", "cancelled"],
  failed: ["dormant", "cancelled"],
  cancelled: [],
};

export function canTransitionLifecycle(
  from: RuntimeLifecycleState,
  to: RuntimeLifecycleState,
): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTransitionLifecycle(
  from: RuntimeLifecycleState,
  to: RuntimeLifecycleState,
): void {
  if (!canTransitionLifecycle(from, to)) {
    throw new Error(`Invalid agent lifecycle transition: ${from} → ${to}`);
  }
}

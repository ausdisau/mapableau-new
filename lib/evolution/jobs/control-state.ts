import { evolutionConfig } from "@/lib/config/evolution";
import { prisma } from "@/lib/prisma";

export async function ensureEvolutionControlState() {
  return prisma.evolutionControlState.upsert({
    where: { id: "singleton" },
    create: { id: "singleton", paused: false },
    update: {},
  });
}

export async function isEvolutionPaused(): Promise<boolean> {
  if (evolutionConfig.paused) return true;
  const state = await prisma.evolutionControlState.findUnique({
    where: { id: "singleton" },
  });
  return Boolean(state?.paused);
}

export async function setEvolutionPaused(input: {
  paused: boolean;
  reason?: string;
  userId?: string;
}) {
  await ensureEvolutionControlState();
  return prisma.evolutionControlState.update({
    where: { id: "singleton" },
    data: {
      paused: input.paused,
      pauseReason: input.paused ? (input.reason ?? "emergency_pause") : null,
      pausedByUserId: input.paused ? (input.userId ?? null) : null,
      pausedAt: input.paused ? new Date() : null,
    },
  });
}

export async function getEvolutionControlState() {
  return ensureEvolutionControlState();
}

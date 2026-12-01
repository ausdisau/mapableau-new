-- AD One: extend AgentRun async lifecycle (non-prod apply only until approved).
-- ALTER TYPE ... ADD VALUE cannot run inside a transaction in older Postgres;
-- Prisma wraps migrations in a transaction — use separate DO blocks where needed.

ALTER TYPE "AgentRunType" ADD VALUE IF NOT EXISTS 'orchestration';

ALTER TYPE "AgentRunStatus" ADD VALUE IF NOT EXISTS 'queued';
ALTER TYPE "AgentRunStatus" ADD VALUE IF NOT EXISTS 'leased';
ALTER TYPE "AgentRunStatus" ADD VALUE IF NOT EXISTS 'waiting';
ALTER TYPE "AgentRunStatus" ADD VALUE IF NOT EXISTS 'cancelled';

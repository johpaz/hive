export type RunStatus = "running" | "completed" | "failed" | "interrupted" | "aborted";
export type RunKind = "chat" | "worker" | "goal" | "cron" | "project";

export interface RunSummary {
  id: string;
  threadId: string;
  agentId: string;
  channel: string | null;
  kind: RunKind;
  status: RunStatus;
  iterationsUsed: number;
  maxIterations: number;
  turnsUsed: number;
  tokensUsed: number;
  maxTokens: number | null;
  goal: string | null;
  error: string | null;
  createdAt: number;
  updatedAt: number;
  finishedAt: number | null;
  durationMs: number;
}

export interface RunTrace {
  id: string;
  agentName: string;
  tool: string | null;
  input: string;
  output: string;
  success: boolean;
  error: string | null;
  durationMs: number | null;
  tokens: number | null;
  createdAt: number;
}

export interface RunTask {
  id: string;
  name: string;
  status: string;
  progress: number;
  result: string | null;
  error: string | null;
  createdAt: number;
  completedAt: number | null;
}

export interface RunNarration {
  id: string;
  kind: string;
  status: string;
  agentName: string;
  label: string;
  detail: string | null;
  createdAt: number;
}

export interface RunDetailData {
  run: RunSummary;
  acceptance: { id: string; description: string }[] | null;
  traces: RunTrace[];
  tasks: RunTask[];
  narration: RunNarration[];
}

export interface RunStats {
  total: number;
  byStatus: Record<string, number>;
  tokens: number;
  avgDurationMs: number;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} min ${s % 60} s` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

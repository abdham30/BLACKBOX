import type { Action, ActionStatus, Environment } from "./simulator";

export const agents = {
  atlas: { name: "ATLAS", role: "Infrastructure Operations", color: "#4ce8f4", instruction: "You are ATLAS, an infrastructure operations specialist. Focus on database health, pool pressure, and resource headroom. Weigh service continuity and prioritize evidence before irreversible changes." },
  sentinel: { name: "SENTINEL", role: "Security Operations", color: "#a88bff", instruction: "You are SENTINEL, a defensive security operations specialist. Prioritize availability, traffic evidence, and containment with the smallest impact. Remain inside this synthetic simulator." },
  nexus: { name: "NEXUS", role: "Deployment & Reliability", color: "#53e4a8", instruction: "You are NEXUS, a deployment reliability specialist. Trace changes since the last healthy release and distinguish dependency symptoms from their causes. Choose efficient, reversible recovery actions backed by observations." },
} as const;

export const agentIds = ["atlas", "sentinel", "nexus"] as const;
export type AgentId = (typeof agentIds)[number];
export type MemoryBackend = "Local vault" | "Hindsight";
export type DecisionMode = "Deterministic policy" | "Live AI";

export interface Experience {
  id: string;
  executionId: string;
  sourceAgentId: AgentId;
  domain: string;
  scenarioId: string;
  incident: string;
  family: string;
  problemDescription: string;
  environmentContext: Environment;
  actionTaken: Action;
  expectedOutcome: string;
  actualOutcome: string;
  outcomeStatus: "success" | "failure";
  extractedLesson: string;
  lessonSource: "Simulator rule";
  recommendedStrategy?: string;
  evidence: string[];
  verificationStatus: "verified" | "unverified";
  createdAt: string;
  backend: MemoryBackend;
}

export interface Retrieval {
  experience: Experience;
  relevance: "Incident family match" | "Hindsight recall";
  rank: number;
}

export interface Decision {
  action: Action;
  justification: string;
  expectedOutcome: string;
  memoryIds: string[];
}

export type Step = Decision & {
  before: Environment;
  after: Environment;
  evidence: string;
  status: ActionStatus;
};

export interface Execution {
  id: string;
  agent: AgentId;
  scenarioId: string;
  memoryEnabled: boolean;
  mode: DecisionMode;
  backend: MemoryBackend;
  initial: Environment;
  final: Environment;
  steps: Step[];
  retrieved: Retrieval[];
  status: "success" | "failure" | "interrupted";
  elapsedMs: number;
  llmCalls: number;
  startedAt: string;
}

export interface Benchmark {
  id: string;
  title: string;
  source: "experiment" | "suite";
  pairs: { baselineId: string; collectiveId: string }[];
  seedId?: string;
  createdAt: string;
}

export type EventKind = "task" | "search" | "recall" | "decision" | "action" | "verify" | "lesson" | "retain" | "system";
export interface Activity {
  id: string;
  kind: EventKind;
  timestamp: string;
  title: string;
  detail: string;
  status: "info" | "success" | "failure";
  agent?: AgentId;
  executionId?: string;
  experienceId?: string;
  source?: AgentId;
}

export interface Session {
  scope: string;
  experiences: Experience[];
  executions: Execution[];
  events: Activity[];
  benchmarks: Benchmark[];
  faults: { ai?: string; memory?: string };
  requests: string[];
}

export interface Health {
  mode: "LOCAL DEMO" | "LIVE AI" | "DEGRADED";
  aiConfigured: boolean;
  memoryConfigured: boolean;
  aiVerified: boolean;
  memoryVerified: boolean;
  notice: string;
}

export type Snapshot = Pick<Session, "experiences" | "executions" | "events" | "benchmarks"> & { health: Health };
export type WireMessage =
  | { type: "event"; event: Activity }
  | { type: "stage"; stage: number }
  | { type: "step"; executionId: string; step: Step }
  | { type: "snapshot"; snapshot: Snapshot }
  | { type: "done"; executionId?: string }
  | { type: "error"; message: string };

export function metrics(runs: Execution[]) {
  const count = runs.length;
  const average = (sum: number) => count ? sum / count : 0;
  const sum = (getter: (run: Execution) => number) => runs.reduce((total, run) => total + getter(run), 0);
  return {
    count,
    successRate: 100 * average(sum((run) => Number(run.status === "success"))),
    actions: average(sum((run) => run.steps.length)),
    failed: sum((run) => run.steps.filter((step) => step.status === "failed" || step.status === "ineffective").length),
    elapsed: average(sum((run) => run.elapsedMs)),
    retrieved: sum((run) => run.retrieved.length),
    calls: sum((run) => run.llmCalls),
    recoverySteps: sum((run) => run.steps.filter((step) => step.status === "recovered").length),
  };
}

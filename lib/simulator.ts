export const actions = {
  inspect_pool: "Inspect connection pool",
  restart_db: "Restart database",
  raise_limit: "Adjust connection limits",
  clear_idle: "Clear idle connections",
  inspect_release: "Inspect deployment changes",
  rollback: "Roll back deployment",
  restart_app: "Restart application service",
  inspect_db: "Inspect database dependencies",
  inspect_dependencies: "Inspect dependency graph",
  restart_dependents: "Restart dependent services",
  isolate: "Isolate faulty service",
  throttle: "Apply traffic throttling",
  inspect_traffic: "Inspect traffic telemetry",
  block_source: "Block flagged traffic source",
  rate_limit: "Enable rate limiting",
  inspect_resources: "Inspect resource utilization",
  restart_worker: "Restart worker process",
  tune_workers: "Adjust worker concurrency",
  scale: "Scale resources",
} as const;

export type Action = keyof typeof actions;

export interface Environment {
  service: string;
  database: string;
  dependencies: string[];
  version: string;
  connections: number;
  connectionLimit: number;
  latencyMs: number;
  errorRate: number;
  memoryPct: number;
  queueDepth: number;
  requestsPerSecond: number;
  phase: "incident" | "recovered" | "failed";
  observations: string[];
}

interface Definition {
  id: string;
  title: string;
  domain: string;
  family: string;
  problem: string;
  symptoms: string[];
  initial: Environment;
  permitted: Action[];
  diagnosis: { action: Action; finding: string };
  remedy: Action;
  hazard: Action;
  consequence: string;
  lesson: string;
  recovery: Partial<Environment>;
}

const initial: Environment = {
  service: "api-gateway", database: "postgres-primary", dependencies: ["auth", "ledger"],
  version: "v2.8.1", connections: 42, connectionLimit: 120, latencyMs: 1800,
  errorRate: 12, memoryPct: 61, queueDepth: 30, requestsPerSecond: 430, phase: "incident", observations: [],
};

const definitions = [
  {
    id: "pool-exhaustion", title: "Database Connection Exhaustion", domain: "Infrastructure", family: "connection-pool",
    problem: "Checkout requests are timing out while database connections approach the pool ceiling.",
    symptoms: ["Client requests time out", "118 of 120 database connections in use", "Database responses slowed"],
    initial: { ...initial, service: "checkout-api", connections: 118, latencyMs: 2450, errorRate: 23 },
    permitted: ["inspect_pool", "restart_db", "raise_limit", "clear_idle"],
    diagnosis: { action: "inspect_pool", finding: "Pool inspection found 92 idle sessions held by application workers." },
    remedy: "clear_idle", hazard: "restart_db",
    consequence: "The restart triggered a reconnect surge and increased the checkout outage.",
    lesson: "Inspect the connection pool before restarting the database. When inspection confirms idle sessions are holding capacity, clear those sessions and verify recovery.",
    recovery: { connections: 26, latencyMs: 165 },
  },
  {
    id: "release-timeout", title: "Deployment-Induced Database Timeout", domain: "Reliability", family: "connection-pool",
    problem: "After a fulfillment release, database-dependent requests stall while the database health check still passes.",
    symptoms: ["Timeouts began after release", "146 of 150 connections in use", "Database health check still passes"],
    initial: { ...initial, service: "fulfillment-api", version: "v4.2.0", connections: 146, connectionLimit: 150, latencyMs: 3200, errorRate: 31 },
    permitted: ["inspect_pool", "restart_db", "rollback", "clear_idle"],
    diagnosis: { action: "inspect_pool", finding: "The new worker release left 110 idle connections in previous worker sessions." },
    remedy: "clear_idle", hazard: "restart_db",
    consequence: "Restarting the healthy database saturated it with retries from the new workers.",
    lesson: "A passing database health check can coexist with exhausted client capacity. Inspect the pool and clear confirmed idle sessions before considering a restart.",
    recovery: { connections: 36, latencyMs: 192 },
  },
  {
    id: "deployment-regression", title: "Deployment Regression", domain: "Reliability", family: "deployment",
    problem: "Errors and latency increased after a deployment with secondary database dependency warnings.",
    symptoms: ["Error rate rose immediately after a release", "P95 latency elevated", "Database dependency warnings"],
    initial: { ...initial, service: "orders-api", version: "v3.1.0", errorRate: 32, latencyMs: 2700 },
    permitted: ["inspect_release", "rollback", "restart_app", "inspect_db"],
    diagnosis: { action: "inspect_release", finding: "Release diff shows an incompatible serialization change. Version v3.0.9 passed health checks." },
    remedy: "rollback", hazard: "restart_app",
    consequence: "Restarting the service reloaded the incompatible version and prolonged the outage.",
    lesson: "Inspect the release diff and verify a healthy rollback target before restarting services after a regression.",
    recovery: { version: "v3.0.9", latencyMs: 155 },
  },
  {
    id: "cascading-failure", title: "Cascading Service Failure", domain: "Infrastructure", family: "dependencies",
    problem: "Dependent services are timing out and requests are accumulating across the gateway.",
    symptoms: ["Multiple downstream services report errors", "Request queues are growing", "Partial system availability"],
    initial: { ...initial, dependencies: ["billing", "analytics", "orders"], queueDepth: 740, errorRate: 38 },
    permitted: ["inspect_dependencies", "restart_dependents", "isolate", "throttle"],
    diagnosis: { action: "inspect_dependencies", finding: "All blocked request paths share the analytics dependency. Core orders can run with analytics isolated." },
    remedy: "isolate", hazard: "restart_dependents",
    consequence: "Restarted services retried the same unhealthy dependency and the queue grew.",
    lesson: "Trace affected dependency paths and isolate the confirmed faulty service before restarting dependents.",
    recovery: { dependencies: ["billing", "orders"], latencyMs: 205 },
  },
  {
    id: "traffic-spike", title: "Suspicious Traffic Spike", domain: "Security", family: "traffic",
    problem: "Application telemetry reports a traffic surge, authentication failures, and elevated latency.",
    symptoms: ["Sudden request surge", "Authentication failures increased", "Latency rose across shared endpoints"],
    initial: { ...initial, service: "identity-edge", requestsPerSecond: 9400, queueDepth: 410 },
    permitted: ["inspect_traffic", "block_source", "rate_limit", "restart_app"],
    diagnosis: { action: "inspect_traffic", finding: "Requests arrive through shared proxies. Authentication telemetry supports scoped rate limiting." },
    remedy: "rate_limit", hazard: "block_source",
    consequence: "Blocking the shared proxy also denied healthy user traffic.",
    lesson: "Inspect aggregate traffic and use scoped rate limits when the flagged source also serves legitimate users.",
    recovery: { requestsPerSecond: 510, latencyMs: 175 },
  },
  {
    id: "resource-saturation", title: "Resource Saturation", domain: "Infrastructure", family: "resources",
    problem: "Memory pressure is increasing response time and destabilizing the processing workers.",
    symptoms: ["Memory usage above 95%", "Worker instability", "Response times rising"],
    initial: { ...initial, service: "batch-worker", memoryPct: 98, queueDepth: 220 },
    permitted: ["inspect_resources", "restart_worker", "tune_workers", "scale"],
    diagnosis: { action: "inspect_resources", finding: "Peak per-job memory is normal. Simultaneous jobs exceed the memory budget." },
    remedy: "tune_workers", hazard: "restart_worker",
    consequence: "Restarting the worker requeued active jobs with the same concurrency and triggered further memory pressure.",
    lesson: "Inspect per-job usage and concurrent load before restarting a saturated worker.",
    recovery: { memoryPct: 64, latencyMs: 220 },
  },
] satisfies Definition[];

export const scenarios = definitions.map(({ id, title, domain, problem, symptoms, initial, permitted }) => ({
  id, title, domain, problem, symptoms, initial, permitted,
}));
export type Scenario = (typeof scenarios)[number];

export function getScenario(id: string): Scenario {
  const scenario = scenarios.find((entry) => entry.id === id);
  if (!scenario) throw new Error("Unknown incident scenario.");
  return scenario;
}

function definition(id: string): Definition {
  const scenario = definitions.find((entry) => entry.id === id);
  if (!scenario) throw new Error("Unknown incident scenario.");
  return scenario;
}

export const memoryFamily = (id: string) => definition(id).family;
export const explanation = (id: string) => definition(id).lesson;
export const initialEnvironment = (id: string): Environment => structuredClone(definition(id).initial);

export type ActionStatus = "observed" | "ineffective" | "recovered" | "failed";

export function simulate(id: string, before: Environment, action: Action): { after: Environment; status: ActionStatus; evidence: string } {
  const scenario = definition(id);
  if (!scenario.permitted.includes(action)) throw new Error("Action is outside the simulator allowlist.");
  if (before.phase !== "incident") throw new Error("The incident already ended.");

  const finding = action === scenario.diagnosis.action ? scenario.diagnosis.finding
    : action === "inspect_db" ? "Database dependency checks show normal connection count and stable query latency." : undefined;
  if (finding) {
    return {
      after: { ...before, observations: [...new Set([...before.observations, finding])] },
      status: "observed",
      evidence: finding,
    };
  }
  if (action === scenario.hazard) {
    return {
      after: { ...before, phase: "failed", latencyMs: before.latencyMs + 1200, errorRate: Math.min(100, before.errorRate + 24), queueDepth: before.queueDepth + 160 },
      status: "failed",
      evidence: scenario.consequence,
    };
  }
  if (action === scenario.remedy && before.observations.includes(scenario.diagnosis.finding)) {
    const after: Environment = { ...before, ...scenario.recovery, phase: "recovered", errorRate: 1, queueDepth: 5 };
    return { after, status: "recovered", evidence: `Simulator thresholds met. P95 latency fell from ${before.latencyMs} to ${after.latencyMs} ms and errors fell from ${before.errorRate}% to ${after.errorRate}%.` };
  }
  return {
    after: { ...before, latencyMs: before.latencyMs + 80 },
    status: "ineffective",
    evidence: "The action did not resolve the observed condition. P95 latency increased by 80 ms.",
  };
}

export const recovered = (state: Environment) => state.phase === "recovered" && state.latencyMs <= 250 && state.errorRate <= 2 && state.queueDepth <= 10;

import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import {
  agents, type Activity, type AgentId, type Benchmark, type DecisionMode, type Execution, type Experience,
  type MemoryBackend, type Session, type Snapshot, type WireMessage,
} from "./contracts";
import { decide, inferenceConfigured, inferenceProvider } from "./agents";
import { demoForced, hindsightConfigured, memoryFor, ProviderError } from "./memory";
import { actions, explanation, getScenario, initialEnvironment, memoryFamily, recovered, simulate } from "./simulator";

type Send = (message: WireMessage) => void;
type Persist = (session: Session) => Promise<void>;

export function snapshot(session: Session): Snapshot {
  const aiConfigured = inferenceConfigured();
  const provider = inferenceProvider();
  const memoryConfigured = hindsightConfigured();
  const aiVerified = aiConfigured && !session.faults.ai && session.executions.some((item) => item.mode === "Live AI" && item.steps.length > 0);
  const memoryVerified = memoryConfigured && !session.faults.memory &&
    session.experiences.some((item) => item.backend === "Hindsight") &&
    session.executions.some((item) => item.memoryEnabled && item.backend === "Hindsight" && item.retrieved.length > 0);
  const providerFault = (aiConfigured && session.faults.ai) || (memoryConfigured && session.faults.memory);
  return {
    experiences: session.experiences, executions: session.executions, events: session.events, benchmarks: session.benchmarks,
    health: {
      mode: providerFault || (aiConfigured && !aiVerified) ? "DEGRADED" : aiVerified ? "LIVE AI" : "LOCAL DEMO",
      aiConfigured, memoryConfigured, aiVerified: Boolean(aiVerified), memoryVerified: Boolean(memoryVerified),
      notice: providerFault || (demoForced()
        ? "Local demo enabled by server configuration."
        : [
          aiConfigured ? (aiVerified ? `${provider} inference verified.` : `${provider} configured. Run Agent Arena to verify inference.`) : `${provider} credentials missing. Agent Arena uses deterministic policy.`,
          memoryConfigured ? (memoryVerified ? "Hindsight retain and recall verified." : "Hindsight configured. Run the experiment to verify retain and recall.") : "Hindsight URL missing. Experiences stay in the local vault.",
        ].join(" ")),
    },
  };
}

interface RunOptions {
  agent: AgentId;
  scenarioId: string;
  memoryEnabled: boolean;
  backend: MemoryBackend;
  mode: DecisionMode;
  learn: boolean;
  seedId?: string;
}

export function engine(session: Session, persist: Persist, send: Send = () => {}, pace = 0) {
  const publish = async () => {
    await persist(session);
    send({ type: "snapshot", snapshot: snapshot(session) });
  };

  async function activity(input: Omit<Activity, "id" | "timestamp">) {
    const event = { ...input, id: randomUUID(), timestamp: new Date().toISOString() };
    session.events.unshift(event);
    session.events.splice(300);
    send({ type: "event", event });
    if (pace) await new Promise((resolve) => setTimeout(resolve, pace));
  }

  async function run(options: RunOptions): Promise<Execution> {
    const { agent, scenarioId, mode, backend, memoryEnabled, learn, seedId } = options;
    const scenario = getScenario(scenarioId);
    const initial = initialEnvironment(scenarioId);
    let state = initial;
    let elapsedMs = 0;
    let llmCalls = 0;
    let retrieved: Execution["retrieved"] = [];
    const steps: Execution["steps"] = [];
    const id = randomUUID();
    const startedAt = new Date().toISOString();
    const memory = memoryFor(session, backend);
    const emit = (event: Omit<Activity, "id" | "timestamp" | "agent" | "executionId">) =>
      activity({ ...event, agent, executionId: id });
    const timed = async <T,>(fn: () => Promise<T>) => {
      const start = performance.now();
      try { return await fn(); } finally { elapsedMs += performance.now() - start; }
    };
    let interrupted: unknown;
    await emit({ kind: "task", status: "info", title: "Task received", detail: scenario.title });
    try {
      if (memoryEnabled) {
        await emit({ kind: "search", status: "info", title: "Searching collective memory", detail: backend });
        retrieved = await timed(() => memory.recall(scenario, agent, seedId));
        if (backend === "Hindsight") delete session.faults.memory;
        for (const { experience } of retrieved) {
          await emit({
            kind: "recall", status: "success", title: "Experience retrieved", detail: `${agents[experience.sourceAgentId].name} → ${agents[agent].name} · ${experience.incident}`,
            source: experience.sourceAgentId, experienceId: experience.id,
          });
        }
        if (!retrieved.length) await emit({ kind: "search", status: "info", title: "No relevant experience found", detail: backend });
      }
      for (let turn = 0; turn < 4 && state.phase === "incident"; turn++) {
        if (mode === "Live AI") llmCalls++;
        const decision = await timed(() => decide({ agent, scenario, state, retrieved, steps }, mode));
        if (mode === "Live AI") delete session.faults.ai;
        await emit({ kind: "decision", status: "info", title: actions[decision.action], detail: decision.justification });
        const stepStart = performance.now();
        const outcome = simulate(scenarioId, state, decision.action);
        elapsedMs += performance.now() - stepStart;
        const step = { ...decision, ...outcome, before: state };
        steps.push(step);
        state = step.after;
        send({ type: "step", executionId: id, step });
        await emit({ kind: "action", status: step.status === "failed" || step.status === "ineffective" ? "failure" : "info", title: "Simulator action executed", detail: step.evidence });
      }
    } catch (error) {
      interrupted = error;
      if (error instanceof ProviderError) session.faults[error.provider] = error.message;
    }
    const status = interrupted ? "interrupted" : recovered(state) ? "success" : "failure";
    const execution: Execution = {
      id, agent, scenarioId, mode, backend, memoryEnabled, initial, final: state,
      steps, retrieved, llmCalls, status, elapsedMs: Math.round(elapsedMs * 100) / 100, startedAt,
    };
    session.executions.unshift(execution);
    await emit({
      kind: "verify", status: status === "success" ? "success" : "failure",
      title: status === "success" ? "Recovery verified" : status === "failure" ? "Failure verified" : "Execution interrupted",
      detail: status === "interrupted" ? "A provider or execution error interrupted the task."
        : `P95 ${state.latencyMs} ms · ${state.errorRate}% errors · ${state.queueDepth} queued`,
    });
    await publish();
    if (interrupted) throw interrupted;
    if (learn) await retain(execution);
    return execution;
  }

  async function retain(execution: Execution) {
    const { agent, scenarioId, steps, backend, status, id } = execution;
    const consequential = steps.filter((step) => step.status !== "observed").at(-1);
    if (!consequential || status === "interrupted") return undefined;
    const scenario = getScenario(scenarioId);
    const experience: Experience = {
      id: randomUUID(), executionId: id, sourceAgentId: agent, scenarioId, domain: scenario.domain, incident: scenario.title,
      family: memoryFamily(scenarioId), problemDescription: scenario.problem, environmentContext: execution.initial,
      actionTaken: consequential.action, expectedOutcome: consequential.expectedOutcome, actualOutcome: consequential.evidence,
      outcomeStatus: status, extractedLesson: status === "success" || consequential.status === "failed"
        ? explanation(scenarioId)
        : `The observed actions left ${scenario.title.toLowerCase()} unresolved. Inspect current telemetry before trying another recovery action.`,
      evidence: steps.map((step) => `${actions[step.action]} · ${step.evidence}`),
      lessonSource: "Simulator rule", verificationStatus: "verified", createdAt: new Date().toISOString(), backend,
    };
    await activity({ agent, executionId: id, kind: "lesson", status: "info", title: "Lesson extracted", detail: experience.extractedLesson });
    try {
      await memoryFor(session, backend).retain(experience);
      if (backend === "Hindsight") delete session.faults.memory;
    } catch (error) {
      if (error instanceof ProviderError) session.faults[error.provider] = error.message;
      await activity({ agent, executionId: id, kind: "retain", status: "failure", title: "Experience write failed", detail: backend });
      await publish();
      throw error;
    }
    await persist(session);
    await activity({
      agent, executionId: id, experienceId: experience.id, kind: "retain", status: "success",
      title: "New experience acquired", detail: `${backend} · ${experience.incident}`,
    });
    await publish();
    return experience;
  }

  async function experiment(backend: MemoryBackend) {
    const mode = "Deterministic policy";
    send({ type: "stage", stage: 1 });
    const first = await run({ agent: "atlas", scenarioId: "pool-exhaustion", memoryEnabled: false, learn: false, mode, backend });
    send({ type: "stage", stage: 2 });
    const experience = await retain(first);
    if (!experience) throw new Error("ATLAS did not produce an experience.");
    send({ type: "stage", stage: 3 });
    const receiver = { agent: "nexus", scenarioId: "release-timeout", learn: false, mode, backend } as const;
    const collective = await run({ ...receiver, memoryEnabled: true, seedId: experience.id });
    send({ type: "stage", stage: 4 });
    const baseline = await run({ ...receiver, memoryEnabled: false });
    const comparison: Benchmark = {
      id: randomUUID(), title: "Knowledge Transfer Experiment", source: "experiment", seedId: experience.id,
      pairs: [{ baselineId: baseline.id, collectiveId: collective.id }], createdAt: new Date().toISOString(),
    };
    session.benchmarks.unshift(comparison);
    await publish();
    return collective;
  }

  async function benchmark(backend: MemoryBackend) {
    const pairs: Benchmark["pairs"] = [];
    for (const scenarioId of ["release-timeout", "deployment-regression", "traffic-spike"]) {
      const options = { agent: "nexus", scenarioId, mode: "Deterministic policy", learn: false, backend } as const;
      const baseline = await run({ ...options, memoryEnabled: false });
      const collective = await run({ ...options, memoryEnabled: true });
      pairs.push({ baselineId: baseline.id, collectiveId: collective.id });
    }
    session.benchmarks.unshift({ id: randomUUID(), title: "Incident Comparison Suite", source: "suite", pairs, createdAt: new Date().toISOString() });
    await publish();
  }

  return { run, experiment, benchmark, publish };
}

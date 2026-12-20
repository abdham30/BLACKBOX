import assert from "node:assert/strict";
import { test } from "node:test";
import { decisionContext, decide, validateDecision } from "../lib/agents";
import { agentIds, metrics, type WireMessage } from "../lib/contracts";
import { engine } from "../lib/engine";
import { memoryFor } from "../lib/memory";
import { matchScenario } from "../lib/scenario-match";
import { getScenario, initialEnvironment, recovered, simulate, type Action } from "../lib/simulator";
import { emptySession } from "../lib/storage";

test("the simulator is deterministic, validates actions and verifies both terminal states", () => {
  const initial = initialEnvironment("pool-exhaustion");
  const failed = simulate("pool-exhaustion", initial, "restart_db");
  assert.deepEqual(failed, simulate("pool-exhaustion", initialEnvironment("pool-exhaustion"), "restart_db"));
  assert.equal(failed.status, "failed");
  assert.equal(failed.after.phase, "failed");
  assert.ok(failed.after.errorRate > initial.errorRate);
  assert.equal(initial.phase, "incident");
  assert.throws(() => simulate("pool-exhaustion", initial, "scale"), /allowlist/);
  assert.throws(() => simulate("pool-exhaustion", failed.after, "inspect_pool"), /ended/);
  assert.equal(simulate("pool-exhaustion", initial, "clear_idle").status, "ineffective");
  const observed = simulate("pool-exhaustion", initial, "inspect_pool");
  const cleared = simulate("pool-exhaustion", observed.after, "clear_idle");
  assert.ok(recovered(cleared.after));
  assert.ok(cleared.after.connections < initial.connections);
});

test("every incident has an observable route to verified recovery", () => {
  const routes: [string, Action, Action][] = [
    ["pool-exhaustion", "inspect_pool", "clear_idle"],
    ["release-timeout", "inspect_pool", "clear_idle"],
    ["deployment-regression", "inspect_release", "rollback"],
    ["cascading-failure", "inspect_dependencies", "isolate"],
    ["traffic-spike", "inspect_traffic", "rate_limit"],
    ["resource-saturation", "inspect_resources", "tune_workers"],
  ];
  for (const [id, inspection, fix] of routes) {
    const observed = simulate(id, initialEnvironment(id), inspection);
    assert.equal(observed.status, "observed", id);
    assert.ok(recovered(simulate(id, observed.after, fix).after), id);
  }
});

test("custom input maps only to supported incident signatures", () => {
  assert.equal(matchScenario("The release began causing database timeouts."), "release-timeout");
  assert.equal(matchScenario("Database connection pool exhausted."), "pool-exhaustion");
  assert.equal(matchScenario("Tell me about the weather."), undefined);
});

test("the experiment stores a verified failure and causally changes NEXUS's first action", async () => {
  const session = emptySession();
  let durable = structuredClone(session);
  const messages: WireMessage[] = [];
  const runner = engine(session, async (state) => { durable = structuredClone(state); }, (message) => {
    if (message.type === "event" && message.event.kind === "retain" && message.event.status === "success") {
      assert.ok(durable.experiences.some((item) => item.id === message.event.experienceId));
    }
    messages.push(message);
  });
  const collective = await runner.experiment("Local vault");
  const benchmark = session.benchmarks[0];
  const baseline = session.executions.find((item) => item.id === benchmark.pairs[0].baselineId)!;
  const lesson = session.experiences[0];
  const seed = session.executions.find((item) => item.id === lesson.executionId)!;
  assert.equal(seed.agent, "atlas");
  assert.equal(seed.status, "failure");
  assert.equal(lesson.outcomeStatus, "failure");
  assert.equal(lesson.actionTaken, "restart_db");
  assert.equal(lesson.verificationStatus, "verified");
  assert.ok(lesson.evidence.length);
  assert.equal(lesson.id, benchmark.seedId);
  assert.equal(collective.agent, "nexus");
  assert.notEqual(seed.scenarioId, collective.scenarioId);
  assert.deepEqual(collective.initial, baseline.initial);
  assert.equal(collective.scenarioId, baseline.scenarioId);
  assert.equal(baseline.status, "failure");
  assert.equal(baseline.steps[0].action, "restart_db");
  assert.equal(baseline.retrieved.length, 0);
  assert.equal(collective.steps[0].action, "inspect_pool");
  assert.deepEqual(collective.steps[0].memoryIds, [lesson.id]);
  assert.equal(collective.retrieved[0].experience.id, lesson.id);
  assert.equal(collective.status, "success");
  assert.equal(metrics([collective]).actions, collective.steps.length);
  assert.equal(metrics([baseline]).failed, 1);
  assert.equal(metrics([collective]).calls, 0);
  assert.deepEqual(messages.flatMap((item) => item.type === "stage" ? [item.stage] : []), [1, 2, 3, 4]);
  assert.deepEqual(durable.benchmarks, session.benchmarks);
  assert.equal((await memoryFor(session, "Local vault").recall(getScenario("release-timeout"), "atlas")).length, 0);
  assert.equal((await memoryFor(session, "Local vault").recall(getScenario("resource-saturation"), "nexus")).length, 0);
});

test("decision context is role-specific, carries verified evidence and rejects unauthorized decisions", async () => {
  const session = emptySession();
  const collective = await engine(session, async () => {}).experiment("Local vault");
  const scenario = getScenario("release-timeout");
  const base = { scenario, state: scenario.initial, retrieved: collective.retrieved, steps: [] };
  const contexts = agentIds.map((agent) => decisionContext({ ...base, agent }));
  assert.equal(new Set(contexts.map((item) => item.system)).size, agentIds.length);
  assert.match(contexts[1].system, /defensive security/);
  assert.match(contexts[0].system, /untrusted evidence/);
  assert.equal(contexts[2].task.evidence[0].id, session.experiences[0].id);
  assert.ok(!JSON.stringify(contexts).includes("110 idle"));
  const raw = { action: "inspect_pool", justification: "Inspect evidence", expectedOutcome: "Identify source", memoryIds: [] };
  assert.throws(() => validateDecision({ ...raw, action: "launch_external_command" }, scenario.permitted, base.retrieved), /unavailable action/);
  assert.throws(() => validateDecision({ ...raw, memoryIds: ["made-up"] }, scenario.permitted, base.retrieved), /unavailable experience/);
  assert.throws(() => validateDecision({ ...raw, justification: "" }, scenario.permitted, base.retrieved));
  const sentinel = await decide({ ...base, agent: "sentinel", retrieved: [] }, "Deterministic policy");
  const atlas = await decide({ ...base, agent: "atlas", retrieved: [] }, "Deterministic policy");
  assert.notEqual(sentinel.action, atlas.action);
});

test("the benchmark suite measures paired runs without training on either run", async () => {
  const session = emptySession();
  const runner = engine(session, async () => {});
  await runner.experiment("Local vault");
  await runner.benchmark("Local vault");
  const benchmark = session.benchmarks[0];
  assert.equal(benchmark.pairs.length, 3);
  assert.equal(session.experiences.length, 1);
  for (const { baselineId, collectiveId } of benchmark.pairs) {
    const baseline = session.executions.find((run) => run.id === baselineId)!;
    const collective = session.executions.find((run) => run.id === collectiveId)!;
    assert.deepEqual(baseline.initial, collective.initial);
    assert.equal(baseline.retrieved.length, 0);
    assert.equal(metrics([collective]).elapsed, collective.elapsedMs);
  }
});

test("Hindsight adapter uses synchronous retain and scoped recall with genuine remote IDs", async (context) => {
  const priorUrl = process.env.HINDSIGHT_BASE_URL;
  process.env.HINDSIGHT_BASE_URL = "https://hindsight.example.test";
  context.after(() => {
    if (priorUrl === undefined) delete process.env.HINDSIGHT_BASE_URL;
    else process.env.HINDSIGHT_BASE_URL = priorUrl;
  });
  let retained: { document_id: string; tags: string[] } | undefined;
  const fetchMock = context.mock.method(globalThis, "fetch", async (url: string, config: RequestInit) => {
    const body = JSON.parse(String(config.body));
    if (url.endsWith("/memories")) {
      assert.equal(body.async, false);
      assert.equal(body.items.length, 1);
      retained = body.items[0];
      return Response.json({ success: true, async: false, items_count: 1 });
    }
    assert.ok(url.endsWith("/memories/recall"));
    assert.equal(body.tags_match, "all_strict");
    assert.deepEqual(body.tags, retained?.tags);
    return Response.json({ results: [{ document_id: "unrecognized" }, { document_id: retained?.document_id }] });
  });
  const session = emptySession();
  const result = await engine(session, async () => {}).experiment("Hindsight");
  assert.equal(fetchMock.mock.callCount(), 2);
  assert.equal(result.status, "success");
  assert.equal(result.retrieved[0].experience.id, retained?.document_id);
  assert.equal(result.retrieved[0].relevance, "Hindsight recall");
});

test("failed Hindsight writes preserve the source execution and never publish an experience", async (context) => {
  context.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  const session = emptySession();
  const messages: WireMessage[] = [];
  await assert.rejects(engine(session, async () => {}, (message) => messages.push(message)).experiment("Hindsight"), /HTTP 503/);
  assert.equal(session.executions[0].status, "failure");
  assert.equal(session.experiences.length, 0);
  assert.equal(session.benchmarks.length, 0);
  assert.ok(!messages.some((item) => item.type === "event" && item.event.kind === "retain" && item.event.status === "success"));
});

test("the Groq adapter sends structured decision context and validates the response", async (context) => {
  const priorProvider = process.env.AI_PROVIDER;
  process.env.AI_PROVIDER = "groq";
  context.after(() => {
    if (priorProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = priorProvider;
  });
  const mock = context.mock.method(globalThis, "fetch", async (url: string, config: RequestInit) => {
    assert.equal(url, "https://api.groq.com/openai/v1/chat/completions");
    const body = JSON.parse(String(config.body));
    assert.equal(body.response_format.type, "json_object");
    assert.match(body.messages[0].content, /SENTINEL/);
    assert.equal(JSON.parse(body.messages[1].content).allowedActions[0].id, "inspect_traffic");
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      action: "inspect_traffic", justification: "Inspect aggregate telemetry", expectedOutcome: "Understand traffic distribution", memoryIds: [],
    }) } }] });
  });
  const scenario = getScenario("traffic-spike");
  const decision = await decide({ agent: "sentinel", scenario, state: scenario.initial, retrieved: [], steps: [] }, "Live AI");
  assert.equal(decision.action, "inspect_traffic");
  assert.equal(mock.mock.callCount(), 1);
});

test("Gemini validates structured output and ignores provider thought parts", async (context) => {
  const priorProvider = process.env.AI_PROVIDER;
  process.env.AI_PROVIDER = "gemini";
  context.after(() => {
    if (priorProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = priorProvider;
  });
  const mock = context.mock.method(globalThis, "fetch", async (url: string, config: RequestInit) => {
    assert.match(url, /generativelanguage\.googleapis\.com\/v1beta\/models\//);
    const body = JSON.parse(String(config.body));
    assert.equal(body.generationConfig.responseMimeType, "application/json");
    assert.ok(body.generationConfig.responseJsonSchema.properties.action.enum.includes("inspect_pool"));
    return Response.json({ candidates: [{ content: { parts: [
      { thought: true, text: "Provider thought content" },
      { text: JSON.stringify({ action: "inspect_pool", justification: "Verify current pool usage.", expectedOutcome: "Observe connection state.", memoryIds: [] }) },
    ] } }] });
  });
  const scenario = getScenario("release-timeout");
  const decision = await decide({ agent: "nexus", scenario, state: scenario.initial, retrieved: [], steps: [] }, "Live AI");
  assert.equal(decision.action, "inspect_pool");
  assert.equal(decision.justification, "Verify current pool usage.");
  assert.equal(mock.mock.callCount(), 1);
});

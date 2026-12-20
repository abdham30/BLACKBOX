import { z } from "zod";
import { agentIds, agents, type WireMessage } from "../../../lib/contracts";
import { engine, snapshot } from "../../../lib/engine";
import { inferenceConfigured } from "../../../lib/agents";
import { hindsightConfigured } from "../../../lib/memory";
import { scenarios } from "../../../lib/simulator";
import { emptySession, loadSession, saveSession } from "../../../lib/storage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Context = { params: Promise<{ operation: string[] }> };
const shared = globalThis as typeof globalThis & { blackboxBusy?: boolean };
const common = z.object({ requestId: z.uuid(), local: z.boolean().default(false) });
const payload = z.discriminatedUnion("operation", [
  common.extend({
    operation: z.literal("execute"),
    agent: z.enum(agentIds),
    scenarioId: z.string().refine((id) => scenarios.some((scenario) => scenario.id === id)),
    memoryEnabled: z.boolean(),
  }),
  common.extend({ operation: z.enum(["experiment", "benchmark", "demo/reset", "benchmark/reset"]) }),
]);

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(_: Request, context: Context) {
  const operation = (await context.params).operation.join("/");
  try {
    const data = snapshot(await loadSession());
    switch (operation) {
      case "state": return json(data);
      case "health": return json({ ...data.health, busy: Boolean(shared.blackboxBusy) });
      case "memory": return json(data.experiences);
      case "executions": return json(data.executions);
      case "benchmark": return json(data.benchmarks);
      case "agents": return json(agentIds.map((id) => ({
        id, name: agents[id].name, role: agents[id].role,
        executions: data.executions.filter((run) => run.agent === id),
      })));
      default: return json({ error: "Unknown endpoint." }, 404);
    }
  } catch (error) {
    console.error(error);
    return json({ error: "Could not read the BLACKBOX workspace." }, 500);
  }
}

export async function POST(request: Request, context: Context) {
  const operation = (await context.params).operation.join("/");
  if (!["execute", "experiment", "benchmark", "demo/reset", "benchmark/reset"].includes(operation)) return json({ error: "Unknown endpoint." }, 404);
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && (!URL.canParse(origin) || new URL(origin).host !== host)) return json({ error: "Cross-origin mutation rejected." }, 403);
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return json({ error: "Send an application/json request." }, 415);
  }
  const raw: unknown = await request.json().catch(() => null);
  const body = payload.safeParse({ ...(typeof raw === "object" && raw !== null ? raw : {}), operation });
  if (!body.success) return json({ error: "Invalid request.", issues: body.error.issues.map((issue) => issue.path.join(".")) }, 400);
  if (shared.blackboxBusy) return json({ error: "An operation is already running. Try again when it completes." }, 409);
  shared.blackboxBusy = true;
  const encoder = new TextEncoder();
  let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (message: WireMessage) => {
        if (!closed) controller.enqueue(encoder.encode(JSON.stringify(message) + "\n"));
      };
      try {
        const session = await loadSession();
        if (session.requests.includes(body.data.requestId)) {
          send({ type: "snapshot", snapshot: snapshot(session) });
          send({ type: "done" });
          return;
        }
        session.requests.unshift(body.data.requestId);
        session.requests.splice(256);
        await saveSession(session);
        const backend = !body.data.local && hindsightConfigured() ? "Hindsight" : "Local vault";
        const mode = !body.data.local && inferenceConfigured() ? "Live AI" : "Deterministic policy";
        const runner = engine(session, saveSession, send, operation === "experiment" ? 390 : operation === "execute" ? 220 : 0);
        if (operation === "demo/reset") {
          const fresh = emptySession();
          fresh.requests.push(body.data.requestId);
          await saveSession(fresh);
          send({ type: "snapshot", snapshot: snapshot(fresh) });
          send({ type: "done" });
        } else if (operation === "benchmark/reset") {
          session.benchmarks = [];
          await runner.publish();
          send({ type: "done" });
        } else if (operation === "experiment") {
          const result = await runner.experiment(backend);
          send({ type: "done", executionId: result.id });
        } else if (operation === "benchmark") {
          await runner.benchmark(backend);
          send({ type: "done" });
        } else if (body.data.operation === "execute") {
          const result = await runner.run({ ...body.data, mode, backend, learn: body.data.memoryEnabled });
          send({ type: "done", executionId: result.id });
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "The operation failed.";
        console.error(error);
        send({ type: "error", message });
      } finally {
        shared.blackboxBusy = false;
        if (!closed) controller.close();
      }
    },
    cancel() { closed = true; },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" },
  });
}

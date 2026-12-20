# BLACKBOX

**One Agent Fails. Every Agent Learns.**

BLACKBOX lets independent agents share evidence from verified simulator executions. ATLAS handles infrastructure operations, SENTINEL handles defensive security operations, and NEXUS handles deployments and reliability. They have distinct instructions, execution histories, and task contexts.

## Run locally

Use Node.js 22 or newer and npm.

```sh
npm ci
npm run dev
```

Open **http://localhost:3000**. The application starts in **Local Demo** when neither provider is configured. In this mode, agents use deterministic policies and persist verified experiences to the local vault. All infrastructure actions occur inside a TypeScript simulator.

## Demo in under 90 seconds

1. From Command Center, select **Initiate knowledge transfer**. The reproducible preset uses deterministic agent policies even when Groq is configured.
2. ATLAS restarts a database under connection pressure. The simulator records a reconnect surge and verifies the failed recovery. BLACKBOX extracts and retains the experience.
3. NEXUS gets a different incident, deployment-induced database timeouts. It retrieves the ATLAS experience, cites it when choosing to inspect the pool, and clears confirmed idle connections. The simulator verifies recovery.
4. The comparison runs the same NEXUS incident with collective memory disabled. It shows each action and observed outcome, plus failed actions, recovery steps, measured latency, retrieved experiences, and decision calls.
5. Open the memory or either execution to inspect provenance. Select **Replay knowledge transfer** for another paired run.

Use **Presentation mode** in the Command Center header to enlarge the network and transfer callouts. In Agent Arena, **Match an incident description** maps service and symptom keywords to one of the supported simulator scenarios and shows the selected assumptions before execution.

**Benchmark Arena** can also run a suite of three paired incidents against the current vault. Both runs start from equivalent state and use the same agent policy. Neither side writes experiences during the suite. Results describe the completed sample and can depend on which experiences were available. Measured time covers recall, decisions, and simulator work. Visual pacing and persistence overhead are excluded.

## Configure providers

Copy `.env.example` to `.env.local` and restart the server after editing it.

| Setting | Purpose |
| --- | --- |
| `DEMO_MODE` | Set to `true` to force deterministic agents and the local vault. |
| `AI_PROVIDER` | `groq` (default) or `gemini`. |
| `GROQ_API_KEY` | Enables live Groq inference in Agent Arena. Keys stay on the server. |
| `GROQ_MODEL` | Groq model with JSON Object Mode support. Defaults to `openai/gpt-oss-20b`. |
| `GEMINI_API_KEY` | Enables live Gemini inference when `AI_PROVIDER=gemini`. |
| `GEMINI_MODEL` | Gemini model with structured output support. Defaults to `gemini-3.5-flash-lite`. |
| `HINDSIGHT_BASE_URL` | Base URL of the Hindsight API. For Cloud, use `https://api.hindsight.vectorize.io`. For self-hosting, use the URL of the running API. |
| `HINDSIGHT_API_KEY` | Bearer key for Cloud or an authenticated self-hosted service. |
| `HINDSIGHT_BANK_ID` | ID of a bank the key can write and recall from. Defaults to `blackbox`. |
| `BLACKBOX_DATA_DIR` | Optional persistent workspace directory. Defaults to `.data`. |

Create or identify a bank using the Hindsight dashboard or supported tools. Then run the knowledge-transfer experiment with your configured backend. BLACKBOX writes with synchronous Retain, queries Recall by session and incident family, and maps returned document IDs to its local provenance records. Successful retention plus a returned experience marks the integration verified in the workspace. Hindsight decides which results it returns. The local vault uses deterministic incident-family matching. [Hindsight Retain](https://docs.hindsight.ai/api-reference/retain-memories/) · [Hindsight Recall](https://docs.hindsight.ai/api-reference/recall-memories/)

Run an incident in **Agent Arena** to verify your inference provider. The model sees observable state, permitted actions, and a small set of retrieved experiences when memory is enabled. Server-side validation checks action IDs and cited experience IDs before the simulator executes. Live decisions may vary between runs. [Groq Chat Completions](https://console.groq.com/docs/api-reference) · [Gemini Structured Outputs](https://ai.google.dev/gemini-api/docs/structured-output)

Configured provider errors appear in the workspace and stop the affected operation. Choose **Use local fallback** to run with deterministic policy and the local vault. Experiences are retrieved from the backend that retained them.

## Architecture

```mermaid
flowchart LR
  UI["Next.js command center"] --> API["Validated route handlers"]
  API --> Agent["ATLAS · SENTINEL · NEXUS"]
  Agent <--> Memory["Hindsight or local vault"]
  Agent --> Decision["Groq, Gemini, or deterministic policy"]
  Decision --> Sim["Deterministic incident simulator"]
  Sim --> Evidence["Verified outcome + evidence"]
  Evidence --> Memory
  Evidence --> Journal["Persistent execution and provenance records"]
  API -->|NDJSON events| UI
```

The UI reads `/api/state` and streams execution events from `POST /api/execute`, `POST /api/experiment`, and `POST /api/benchmark`. Read endpoints also expose health, agents, executions, memories, and benchmark history. Writes are serialized within one server process, and request IDs deduplicate replays. Experiences enter the vault through verified execution records.

## Verification

```sh
npm run lint
npm run typecheck
npm test
npm run test:ui
npm run build
```

The browser tests use an isolated workspace on port 5174. On Windows they use installed Chrome or Edge when available. Otherwise install Playwright Chromium with `npx playwright install chromium`. Set `BLACKBOX_REUSE_TEST_SERVER=1` only to reuse an already running test server with an isolated data directory. The test suite resets that workspace. Unit tests exercise provider HTTP contracts with stubbed responses. A credentialed run is required to verify a real provider end to end.

## Scope

- Designed for one trusted local workspace on one server process. Persistent JSON stores full provenance. Shared deployments require access control and multi-process storage.
- **Reset demo** clears the local workspace and rotates the recall scope. Hindsight documents remain in the external bank under the previous scope.
- The curated scenario catalog controls the simulator action space. Verified outcomes establish what happened in those environments. The lesson source and retrieval rank are recorded separately.

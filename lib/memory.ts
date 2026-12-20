import { z } from "zod";
import type { AgentId, Experience, MemoryBackend, Retrieval, Session } from "./contracts";
import { actions, memoryFamily, type Scenario } from "./simulator";

export class ProviderError extends Error {
  constructor(readonly provider: "ai" | "memory", message: string) {
    super(message);
  }
}

export const demoForced = () => process.env.DEMO_MODE?.toLowerCase() === "true";
export const hindsightConfigured = () => !demoForced() && Boolean(process.env.HINDSIGHT_BASE_URL?.trim());

const responseShape = z.object({
  results: z.array(z.object({ document_id: z.string().nullish(), metadata: z.record(z.string(), z.unknown()).nullish() })),
});

async function hindsight(path: string, body: unknown) {
  const host = process.env.HINDSIGHT_BASE_URL?.trim().replace(/\/+$/, "");
  const bank = encodeURIComponent(process.env.HINDSIGHT_BANK_ID?.trim() || "blackbox");
  const key = process.env.HINDSIGHT_API_KEY?.trim();
  try {
    const response = await fetch(`${host}/v1/default/banks/${bank}/memories${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new ProviderError("memory", `Hindsight returned HTTP ${response.status}. Check the bank, base URL, and credentials.`);
    return await response.json();
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    throw new ProviderError("memory", "Hindsight could not be reached or returned an unreadable response.");
  }
}

export function memoryFor(session: Session, backend: MemoryBackend, scope = session.scope) {
  const scopeTag = `blackbox-${scope}`;
  return {
    async retain(experience: Experience) {
      if (backend === "Hindsight") {
        const content = [
          `In a BLACKBOX infrastructure simulation, agent ${experience.sourceAgentId.toUpperCase()} handled ${experience.incident}.`,
          experience.problemDescription,
          `Action: ${actions[experience.actionTaken]}. Outcome: ${experience.outcomeStatus}. ${experience.actualOutcome}`,
          `Verified simulation lesson: ${experience.extractedLesson}`,
          `Evidence: ${experience.evidence.join(" ")}`,
        ].join("\n");
        const result = await hindsight("", {
          async: false,
          items: [{
            content, context: "Verified BLACKBOX incident simulation experience",
            document_id: experience.id, timestamp: experience.createdAt,
            metadata: { experience_id: experience.id, execution_id: experience.executionId, source_agent: experience.sourceAgentId },
            tags: [scopeTag, `family-${experience.family}`, `experience-${experience.id}`],
          }],
        });
        if (!z.object({ success: z.literal(true), async: z.literal(false), items_count: z.number().int().positive() }).safeParse(result).success) {
          throw new ProviderError("memory", "Hindsight did not confirm the experience write.");
        }
      }
      session.experiences.unshift(experience);
    },
    async recall(scenario: Scenario, agent: AgentId, seedId?: string): Promise<Retrieval[]> {
      const family = memoryFamily(scenario.id);
      const eligible = session.experiences.filter((item) =>
        item.backend === backend && item.sourceAgentId !== agent &&
        item.verificationStatus === "verified" && (!seedId || item.id === seedId));
      if (backend === "Local vault") {
        return eligible.filter((item) => item.family === family).slice(0, 3)
          .map((experience, index) => ({ experience, rank: index + 1, relevance: "Incident family match" }));
      }
      const result = responseShape.safeParse(await hindsight("/recall", {
        query: `${scenario.title}. ${scenario.problem} Observed: ${scenario.symptoms.join(". ")}. What actions failed, and what verified recovery lessons apply?`,
        tags: [scopeTag, `family-${family}`, ...(seedId ? [`experience-${seedId}`] : [])], tags_match: "all_strict",
        budget: "mid", max_tokens: 1600, types: ["world", "experience"],
      }));
      if (!result.success) throw new ProviderError("memory", "Hindsight returned an unexpected recall response.");
      const indexById = new Map(eligible.map((experience) => [experience.id, experience]));
      const matches = new Map<string, Experience>();
      for (const fact of result.data.results) {
        const id = fact.document_id ?? fact.metadata?.experience_id;
        if (typeof id !== "string") continue;
        const experience = indexById.get(id);
        if (experience?.family === family) matches.set(id, experience);
      }
      return [...matches.values()].slice(0, 3).map((experience, index) => ({ experience, rank: index + 1, relevance: "Hindsight recall" }));
    },
  };
}

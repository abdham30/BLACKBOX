const signatures = [
  ["release-timeout", [/\b(deploy\w*|release|rollout)\b/i, /\b(database|postgres|sql)\b/i, /\b(timeout\w*|connection\w*|stalls?)\b/i]],
  ["pool-exhaustion", [/\b(database|postgres|sql)\b/i, /\b(pool|connections?)\b/i, /\b(exhaust\w*|idle|saturat\w*|limit\w*|timeouts?)\b/i]],
  ["deployment-regression", [/\b(deploy\w*|release|rollout|rollback)\b/i, /\b(regress\w*|errors?|latency|fail\w*)\b/i]],
  ["cascading-failure", [/\b(cascad\w*|dependenc\w*|downstream)\b/i, /\b(fail\w*|outage|unavailab\w*|queues?|timeouts?)\b/i]],
  ["traffic-spike", [/\b(traffic|requests?|authentication)\b/i, /\b(spike|surge|suspicious|rate limit)\b/i]],
  ["resource-saturation", [/\b(memory|workers?|resource)\b/i, /\b(saturat\w*|pressure|unstable|concurrency|exhaust\w*)\b/i]],
] as const;

export function matchScenario(description: string) {
  return signatures.find(([, signals]) => signals.every((signal) => signal.test(description)))?.[0];
}

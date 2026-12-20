import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Session } from "./contracts";

export function emptySession(): Session {
  return { scope: randomUUID(), experiences: [], executions: [], events: [], benchmarks: [], faults: {}, requests: [] };
}

function directory() {
  // This directory contains runtime data outside the bundled application.
  return resolve(/* turbopackIgnore: true */ process.env.BLACKBOX_DATA_DIR || ".data");
}

export async function loadSession(): Promise<Session> {
  try {
    return JSON.parse(await readFile(join(directory(), "session.json"), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptySession();
    throw error;
  }
}

export async function saveSession(session: Session) {
  const dir = directory();
  await mkdir(dir, { recursive: true });
  const pending = join(dir, "session.pending");
  await writeFile(pending, JSON.stringify(session), "utf8");
  await rename(pending, join(dir, "session.json"));
}

import { Console } from "./console";
import { snapshot } from "../lib/engine";
import { emptySession, loadSession } from "../lib/storage";

export const dynamic = "force-dynamic";

export default async function Home() {
  let initial;
  let loadError = "";
  try {
    initial = snapshot(await loadSession());
  } catch {
    initial = snapshot(emptySession());
    loadError = "The workspace history could not be read.";
  }
  return <Console initial={initial} loadError={loadError} />;
}

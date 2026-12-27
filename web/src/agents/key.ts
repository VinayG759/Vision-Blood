// @ts-expect-error the organisers' runtime has no types
import * as byok from "../../toolkit/runtime/byok.js";

export interface Key { key: string; router: string; model: string }
interface Service { name: string; router: string; model: string; starts: string[] }

/** The same services, addresses and models as the organisers' own settings panel (toolkit/runtime/ui.js). */
export const SERVICES: Service[] = [
  { name: "Otari", router: "https://api.otari.ai/api/v1", model: "alibaba/qwen3.8-flash", starts: ["otk_"] },
  { name: "Otari EU", router: "https://eu.api.otari.ai/api/v1", model: "alibaba/qwen3.8-flash", starts: ["otk_v1_eu_"] },
  { name: "Google AI Studio", router: "https://generativelanguage.googleapis.com/v1beta/openai", model: "models/gemini-3.8-flash", starts: ["AIza", "AQ."] },
  { name: "Groq", router: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-120b", starts: ["gsk_"] },
  { name: "OpenRouter", router: "https://openrouter.ai/api/v1", model: "google/gemma-4-31b-it:free", starts: ["sk-or-"] },
  { name: "OpenAI", router: "https://api.openai.com/v1", model: "gpt-5.5", starts: ["sk-proj-", "sk-svcacct-"] },
  { name: "Anthropic", router: "https://api.anthropic.com/v1", model: "claude-sonnet-4-6", starts: ["sk-ant-"] },
];

/** The organisers' runtime keeps keys in this browser's storage. Ours is one entry there, so there is one place for keys. */
const ENTRY = "blood-finder";

export function savedKey(): Key | null {
  const entry = byok.loadByokStore().profiles.find((p: { id: string }) => p.id === ENTRY);
  return entry ? { key: entry.key, router: entry.router, model: entry.model } : null;
}

export function saveKey(own: Key) {
  byok.upsertByokProfile({ ...own, id: ENTRY });
  if (savedKey()?.key !== own.key) throw new Error("This browser did not keep the key. Allow this site to store data, then try again.");
}

export function forgetKey() {
  byok.deleteByokProfile(ENTRY);
}

/** Whose key this is, by how it starts. The longest match wins, so an Otari EU key is not taken for a US one. */
export function serviceFor(key: string): Service | undefined {
  const length = (s: Service) => Math.max(0, ...s.starts.filter((start) => key.trim().startsWith(start)).map((start) => start.length));
  return SERVICES.filter(length).sort((a, b) => length(b) - length(a))[0];
}

/** Fills in what was left blank. A key is never paired with a guessed address: it would go to the wrong company. */
export function completeKey(typed: Key): Key {
  const key = typed.key.trim();
  if (!key) throw new Error("Paste your key first.");
  const router = typed.router.trim() ? cleanAddress(typed.router.trim()) : serviceFor(key)?.router;
  if (!router) throw new Error("We cannot tell which AI service this key is for. Enter its address.");
  const model = typed.model.trim() || SERVICES.find((s) => s.router === router)?.model;
  if (!model) throw new Error("Enter the model this service should use.");
  return { key, router, model };
}

function cleanAddress(typed: string): string {
  const url = URL.canParse(typed) ? new URL(typed) : null;
  const thisComputer = url?.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  if (!url || (url.protocol !== "https:" && !thisComputer)) throw new Error("Enter the full address, starting with https://");
  if (url.search || url.hash || url.username || url.password) throw new Error("Enter the address alone, without a key in it.");
  return url.href.replace(/\/+$/, "");
}

// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://lakeside.example/" }
import { afterEach, expect, test, vi } from "vitest";
// @ts-expect-error the organisers' runtime has no types
import { loadByokStore, upsertByokProfile } from "../../toolkit/runtime/byok.js";
import { completeKey, forgetKey, savedKey, saveKey, serviceFor } from "./key";

afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });
const groq = { key: "gsk_made_up", router: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-120b" };

test("nothing is saved at the start", () => expect(savedKey()).toBeNull());

test("a key is kept in the organisers' own storage, and nowhere else", () => {
  saveKey(groq);
  expect(savedKey()).toEqual(groq);
  expect(loadByokStore().profiles).toHaveLength(1);
  expect(document.cookie).toBe("");
  expect(location.href).toBe("https://lakeside.example/");
});

test("a second key replaces the first", () => {
  saveKey(groq);
  saveKey({ ...groq, key: "gsk_second" });
  expect(savedKey()!.key).toBe("gsk_second");
  expect(JSON.stringify(localStorage)).not.toContain("gsk_made_up");
});

test("deleting the key leaves nothing of it and does not switch to another saved one", () => {
  upsertByokProfile({ id: "other", key: "sk-other", router: "https://other.example/v1" });
  saveKey(groq);
  forgetKey();
  expect(savedKey()).toBeNull();
  expect(JSON.stringify(localStorage)).not.toContain("gsk_made_up");
});

test("says so when the browser refuses to keep the key", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
  expect(() => saveKey(groq)).toThrow("This browser did not keep the key.");
});

test.each([
  ["otk_v1_abc", "Otari"], ["otk_v1_eu_abc", "Otari EU"], ["gsk_abc", "Groq"], ["AIzaabc", "Google AI Studio"],
  ["sk-or-v1-abc", "OpenRouter"], ["sk-proj-abc", "OpenAI"], ["sk-ant-abc", "Anthropic"],
])("knows whose key %s is", (key, name) => expect(serviceFor(key)?.name).toBe(name));

test("blank address and model are filled in from the key's own service", () => {
  expect(completeKey({ key: " gsk_made_up ", router: "", model: "" })).toEqual(groq);
});

test("an unknown key is never given a guessed address", () => {
  expect(() => completeKey({ key: "sk-abc", router: "", model: "" })).toThrow("We cannot tell which AI service this key is for. Enter its address.");
});

test("a typed address and model are used as typed", () => {
  expect(completeKey({ key: "abc", router: "https://ai.example/v1/", model: "big" })).toEqual({ key: "abc", router: "https://ai.example/v1", model: "big" });
  expect(completeKey({ key: "abc", router: "http://localhost:11434/v1", model: "big" }).router).toBe("http://localhost:11434/v1");
});

test("a picked service brings its own model", () => {
  expect(completeKey({ key: "sk-abc", router: "https://api.openai.com/v1", model: "" }).model).toBe("gpt-5.5");
});

test.each([
  [{ key: " ", router: "", model: "" }, "Paste your key first."],
  [{ key: "abc", router: "ai.example/v1", model: "big" }, "Enter the full address, starting with https://"],
  [{ key: "abc", router: "http://ai.example/v1", model: "big" }, "Enter the full address, starting with https://"],
  [{ key: "abc", router: "https://ai.example/v1?key=abc", model: "big" }, "Enter the address alone, without a key in it."],
  [{ key: "abc", router: "https://ai.example/v1", model: "" }, "Enter the model this service should use."],
])("refuses what cannot work: %o", (typed, reason) => expect(() => completeKey(typed)).toThrow(reason));

import { expect, test, vi } from "vitest";

vi.mock("./key", () => ({ savedKey: () => null }));

test("the words sent to the AI and its reply join the engine's own events, and the engine gets the same answer", async () => {
  const { noted } = await import("./engine");
  const notes: any[] = [], reply = { content: "", toolCalls: [{ id: "k1", function: { name: "website_check_stock", arguments: "{}" } }] };
  const messages: object[] = [{ role: "user", content: "Q" }];
  const chat = noted(async function () { messages.push({ role: "assistant" }); return reply; });
  expect(await chat.call({ trace: { note: (kind, fields) => notes.push([kind, fields]) } }, { messages, parentSpan: "a1" })).toBe(reply);
  expect(notes).toEqual([
    ["ai_request", { parent: "a1", messages: [{ role: "user", content: "Q" }] }], // as it was when it left
    ["ai_reply", { parent: "a1", content: "", toolCalls: [{ name: "website_check_stock", arguments: "{}" }] }],
  ]);
});

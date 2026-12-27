// A stand-in for the AI service that follows our agents' written rules exactly, so the wiring can be
// tested without spending anything. It proves the plumbing, never that a real model behaves.
import http from "node:http";

const text = (m) => (typeof m?.content === "string" ? m.content : (m?.content ?? []).map((p) => p.text ?? "").join(""));

function answer({ messages, tools = [] }) {
  const names = tools.map((t) => t.function.name);
  const said = text(messages.filter((m) => m.role === "user").at(-1));
  const results = messages.slice(messages.findLastIndex((m) => m.role === "user") + 1).filter((m) => m.role === "tool").map(text);
  const stock = /Do you have (\d+) units? of ((?:AB|A|B|O)[+-])/.exec(said);
  if (said.startsWith("FIND: ")) {
    if (results.length) return { content: `Asked ${results.length} places.` };
    return { calls: names.filter((n) => n.endsWith("_blood")).map((n) => [n, { request: said.slice(6) }]) };
  }
  if (stock && names.includes("website_check_stock")) {
    if (!results.length) return { calls: [["website_check_stock", { group: stock[2] }]] };
    const row = /"place":\s*"(\w+)"[\s\S]*?"units":\s*(\d+)[\s\S]*?"hoursSinceUpdate":\s*(\d+)/.exec(results.at(-1));
    return { content: row ? `STOCK ${row[1]} ${stock[2]} ${row[2]} ${row[3]}` : `I could not read my stock. ${results.at(-1).slice(0, 120)}` };
  }
  const need = /need (\d+) units? of ((?:AB|A|B|O)[+-])/.exec(said);
  if (need && names.includes("website_fill_request")) {
    return results.length ? { content: "Check the request and press the button." } : { calls: [["website_fill_request", { group: need[2], units: Number(need[1]) }]] };
  }
  return { content: "I can only help find blood." };
}

/** `slow` is how many milliseconds each answer takes, to see the page as it is with a real model. */
export function startFakeModel(port, slow = 0) {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (req.method !== "POST") return res.writeHead(204, cors).end();
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    if (slow) await new Promise((r) => setTimeout(r, slow * (0.6 + Math.random())));
    const a = answer(body);
    seen.push({ body, answer: a, key: req.headers.authorization ?? "" });
    const delta = a.calls
      ? { tool_calls: a.calls.map(([name, args], index) => ({ index, id: `c${seen.length}_${index}`, type: "function", function: { name, arguments: JSON.stringify(args) } })) }
      : { content: a.content };
    const chunk = (d, finish_reason) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: body.model, choices: [{ index: 0, delta: d, finish_reason }] })}\n\n`;
    res.writeHead(200, { ...cors, "content-type": "text/event-stream" });
    res.end(chunk({ role: "assistant", ...delta }, null) + chunk({}, a.calls ? "tool_calls" : "stop") + "data: [DONE]\n\n");
  });
  return new Promise((ok) => server.listen(port, () => ok({ seen, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) })));
}

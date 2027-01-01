// A stand-in for the AI service that follows our agents' written rules exactly, so the wiring can be
// tested without spending anything. It proves the plumbing, never that a real model behaves.
import { readFileSync } from "node:fs";
import http from "node:http";
import { text as readText } from "node:stream/consumers";

const text = (m) => (typeof m?.content === "string" ? m.content : (m?.content ?? []).map((p) => p.text ?? "").join(""));

/** An inner agent's answer arrives wrapped; a real model repeats only its words. */
function words(result) {
  try { return JSON.parse(result).text ?? result; } catch { return result; }
}

function answer({ messages, tools = [] }) {
  const names = tools.map((t) => t.function.name);
  const said = text(messages.filter((m) => m.role === "user").at(-1));
  const results = messages.slice(messages.findLastIndex((m) => m.role === "user") + 1).filter((m) => m.role === "tool").map(text).map(words);
  const stock = /Do you have (\d+) units? of ((?:AB|A|B|O)[+-])/.exec(said);
  if (said.startsWith("FIND: ")) {
    if (results.length) return { content: `Asked ${results.length} places.` };
    return { calls: names.filter((n) => n.endsWith("_blood")).map((n) => [n, { request: said.slice(6) }]) };
  }
  if (said.startsWith("OUTSIDE: ")) return results.length ? { content: "Asked." } : { calls: [["outside_reader", { request: said.slice(9) }]] };
  if (said.startsWith("CHECK: ")) return results.length ? { content: "Checked." } : { calls: [["site_checker", { request: said.slice(7) }]] };
  if (names.includes("agent_customs_agent_customs")) return results.length ? { content: "Done." } : { calls: [["agent_customs_agent_customs", { request: said }]] };
  if (names.includes("outside_site")) {
    if (!results.length) return { calls: [["outside_site", { request: said }]] };
    if (results.length > 1) return { content: "Done." };
    const units = Number(/STOCK \w+ \S+ (\d+)/.exec(results[0])?.[1] ?? 0);
    return { calls: [["website_record_reply", { status: units ? "has" : "cannot_help", units, quote: results[0].slice(0, 300) }]] };
  }
  const told = /^REPORT: ((?:AB|A|B|O)[+-])$/.exec(said);
  if (told) return results.length ? { content: "The register has it." } : { calls: [["website_report_count", { group: told[1] }]] };
  const helper = names.find((n) => n === "storage_agent" || n === "alert_agent");
  if (helper && /^(OWN:|ALERT)/.test(said)) {
    return results.length ? { content: results.at(-1) } : { calls: [[helper, { request: said.replace(/^OWN: /, "") }]] };
  }
  const alert = /ALERT (.+?), \d+ km away, needs (.+?)\. We have (\d+)/.exec(said);
  if (alert) return { content: `${alert[1]} needs ${alert[2]} and we have ${alert[3]}. Please call them now.` };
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

// The same made-up records the real databases are filled with.
const places = JSON.parse(readFileSync(new URL("../../switchboard/db/places.json", import.meta.url), "utf8"));
const inDate = (place, group) => places[place].bags[group].filter((days) => days >= 0).length;

/** `slow` is how many milliseconds each answer takes, to see the page as it is with a real model. */
export function startFakeModel(port, slow = 0) {
  const seen = [], stockAsked = [], reported = [];
  const server = http.createServer(async (req, res) => {
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    const url = new URL(req.url, "http://localhost");
    const place = /^\/api\/stock\/(\w+)$/.exec(url.pathname)?.[1];
    if (req.method === "GET" && place) {
      stockAsked.push(url);
      const group = url.searchParams.get("group");
      return res.writeHead(200, { ...cors, "content-type": "application/json" }).end(JSON.stringify({ place, name: places[place].name, group, units: inDate(place, group), hoursSinceUpdate: 1 }));
    }
    const bank = /^\/api\/register\/(\w+)$/.exec(url.pathname)?.[1];
    if (req.method === "POST" && bank) {
      reported.push(url);
      const group = url.searchParams.get("group");
      return res.writeHead(200, { ...cors, "content-type": "application/json" }).end(JSON.stringify({ place: bank, group, units: inDate(bank, group), minutesAgo: 0 }));
    }
    if (url.pathname === "/api/rooms") return res.writeHead(503, cors).end(); // no switchboard here: the search must work without it
    if (req.method !== "POST") return res.writeHead(204, cors).end();
    const raw = await readText(req).catch(() => null); // the page left before it had sent everything
    if (raw === null) return;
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
  return new Promise((ok) => server.listen(port, () => ok({ seen, stockAsked, reported, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) })));
}

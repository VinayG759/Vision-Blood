// Small made-up sites, one good and the rest each broken in one way, to test "Connect your own site".
import http from "node:http";

const agent = (tools = []) => ({
  llm_config: { model_name: "any" },
  tools: [{ name: "desk", function: { description: "Books bike repairs.", parameters: { type: "object", properties: { request: { type: "string" } } } }, instructions: "You are the desk of a bike repair shop.", tools }],
});
const entry = (name, description) => ({ name, hocon: `./${name}.json`, description });
const shop = { brand: "Bike repair shop", networks: [entry("shop", "Books repairs.")] };
const site = (manifest, network = agent()) => ({ "agent-manifest.json": manifest, "shop.json": network });

const SITES = {
  good: site(shop),
  many: { "agent-manifest.json": { brand: "Store", networks: [entry("front", "Answers general questions."), entry("bookings", "Makes bookings.")] }, "bookings.json": agent() },
  none: {},
  page: { "agent-manifest.json": "<!doctype html><title>Our app shows its home page for every address</title>" },
  empty: site({ brand: "Nothing here", networks: [] }),
  invalid: site(shop, agent(["a_tool_nobody_made"])),
  nofile: { "agent-manifest.json": shop },
  oldactions: site({ ...shop, actions: { version: 7, bridge: "./bridge.html" } }),
  nobridge: site({ ...shop, actions: { version: 1 } }),
  farbridge: site({ ...shop, actions: { version: 1, bridge: "https://elsewhere.example/bridge.html" } }),
  silent: { ...site({ ...shop, actions: { version: 1, bridge: "./bridge.html" } }), "bridge.html": "<!doctype html><title>No script here</title>" },
};

/** Serves them all: /good/, /many/ and so on. Port 0 takes any free one. */
export function startSites(port = 0) {
  const server = http.createServer((req, res) => {
    const [, folder, file] = new URL(req.url, "http://localhost").pathname.split("/");
    const found = SITES[folder]?.[file];
    if (found === undefined) return res.writeHead(404, { "access-control-allow-origin": "*" }).end();
    res.writeHead(200, { "access-control-allow-origin": "*", "content-type": file.endsWith(".html") ? "text/html" : "application/json" });
    res.end(typeof found === "string" ? found : JSON.stringify(found));
  });
  return new Promise((ok) => server.listen(port, () => ok({
    at: `http://localhost:${server.address().port}`,
    stop: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }),
  })));
}

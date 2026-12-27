// Runs in the browser on a test page: one message to this site's own agent, on the organisers' runtime.
import { Engine } from "/runtime/index.js";

window.say = async ({ message, approve, visit }) => {
  const engine = new Engine({ originUrl: location.origin, sandboxWorkerUrl: "/runtime/sandbox-worker.js" });
  const asked = [];
  engine.onConsent = async (c) => (asked.push([c.peerOrigin, c.requestText]), approve === "all" ? "allow" : "decline");
  const start = performance.now();
  const result = await engine.runTurn(message, { slyData: visit ? { visit } : {} }).catch((e) => ({ text: "", error: String(e.message) }));
  const replies = engine.trace.events.filter((e) => e.kind === "remote_call" && e.phase === "end")
    .map((e) => ({ from: e.peerOrigin, network: e.network, reply: e.responsePreview, error: e.error, ms: Math.round(e.durationMs) }));
  const helpers = engine.trace.events.filter((e) => e.kind === "tool" && e.phase === "end").map((e) => [e.tool, e.resultPreview]);
  return { helpers, text: result.text, error: result.error, asked, replies, seconds: (performance.now() - start) / 1000 };
};

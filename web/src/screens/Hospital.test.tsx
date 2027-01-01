// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi, type Mock } from "vitest";
import type { FinderEvent } from "../agents/finder";
import type { EngineEvent } from "../agents/log";
import type { Move } from "../agents/moves";
import { question, type Answer } from "../agents/reply";
import type { City } from "../city/city";
import { Hospital } from "./Hospital";

let engine: (e: EngineEvent) => void, move: (m: Move) => void, tell: (e: FinderEvent) => void, finder: any, city: Record<keyof City, ReturnType<typeof vi.fn>>, say: Mock<(words: string) => Promise<string>>;
const visit = vi.fn();
const user = userEvent.setup();
const ADDRESSES = { lakeside: "https://l.test", northgate: "https://n.test", eastside: "https://e.test", riverside: "https://r.test", register: "https://reg.test" };

beforeEach(async () => {
  finder = { search: vi.fn(async (_g, _u, on, onMove, onEvent) => { tell = (e) => act(() => on(e)); engine = (e) => act(() => onEvent(e)); move = (m) => act(() => onMove(m)); }), cancel: vi.fn(), next: vi.fn() };
  city = Object.fromEntries(["setHome", "open", "rest", "need", "ask", "reply", "highlight", "none", "ring", "talk", "ride", "guest", "reset", "destroy", "speed"].map((k) => [k, vi.fn()])) as typeof city;
  say = vi.fn(async () => "I put 1 unit of B- in the request. Check it and press the button.");
  render(<Hospital home="lakeside" finder={finder} openCity={async () => city as unknown as City} say={say} addresses={ADDRESSES} newEngine={vi.fn()} joined={null} openRoom={() => Promise.reject(new Error("no switchboard"))} visit={visit} />);
  await act(async () => {});
});
afterEach(cleanup);

const answer = (place: Answer["place"], status: Answer["status"], units = 0): FinderEvent => ({ type: "replied", answer: { place, status, units, reply: "" } });
const find = () => user.click(screen.getByRole("button", { name: "Find blood now" }));
const row = (name: string) => screen.getByText(name).closest("li")!;

test("starts on AB negative, two units, and claims nothing about stock it has not checked", () => {
  expect(screen.getByRole("button", { name: "AB−", pressed: true })).toBeTruthy();
  expect(screen.queryByText(/You have/)).toBeNull();
  expect(screen.getByText("Made-up places and stock")).toBeTruthy();
  expect(screen.getByText("Vision Blood")).toBeTruthy();
});

test("shows which sites are asked, and the exact question, before the press", async () => {
  const sites = within(screen.getByRole("list", { name: "Sites that will be asked" }));
  expect(sites.getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Northgate Hospitaln.test", "Eastside Blood Banke.test", "Riverside Blood Bankr.test", "National Blood Registerreg.test"]);
  await user.click(screen.getByRole("button", { name: "One more" }));
  expect(screen.getByText(question("AB-", 3))).toBeTruthy();
});

test("this hospital's own storage is checked on its own card", async () => {
  await find();
  expect(within(row("Your own storage")).getByText("Checking")).toBeTruthy();
  tell(answer("lakeside", "failed"));
  expect(within(row("Your own storage")).getByText("Could not check, please look")).toBeTruthy();
  expect(city.reply).not.toHaveBeenCalled();
});

test("blood in its own storage: says so, and points at nobody else", async () => {
  await find();
  tell(answer("eastside", "has", 3));
  tell(answer("lakeside", "has", 2));
  tell({ type: "decided", decision: { state: "here", units: 2 } });
  expect(screen.getByRole("heading", { name: "You have it here" })).toBeTruthy();
  expect(screen.getByText("2 units of AB− in your own storage")).toBeTruthy();
  expect(within(row("Riverside Blood Bank")).getByText("Not needed")).toBeTruthy(); // not left looking busy
  expect(within(row("Eastside Blood Bank")).getByText("Has 3 units")).toBeTruthy();
  expect(screen.queryByRole("link", { name: /Call/ })).toBeNull();
  expect(city.highlight).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Start again" }));
  expect(screen.getByRole("heading", { name: "Which blood do you need?" })).toBeTruthy();
});

test("one press asks for exactly what is on the screen", async () => {
  await user.click(screen.getByRole("button", { name: "One more" }));
  await find();
  expect(finder.search).toHaveBeenCalledTimes(1);
  expect(finder.search.mock.calls[0].slice(0, 2)).toEqual(["AB-", 3]);
  expect(screen.getByRole("heading").textContent).toContain("Asking everyone for 3 units of");
  expect(screen.queryByRole("button", { name: "Find blood now" })).toBeNull();
});

test("each place changes only when its own reply is in", async () => {
  await find();
  expect(within(row("Eastside Blood Bank")).getByText("About to ask")).toBeTruthy();
  tell({ type: "asked", place: "eastside" });
  expect(city.ask).toHaveBeenCalledWith("eastside");
  tell(answer("northgate", "no"));
  tell(answer("riverside", "has", 2));
  tell(answer("hilltop", "old", 2));
  expect(within(row("Northgate Hospital")).getByText("Has none")).toBeTruthy();
  expect(within(row("Riverside Blood Bank")).getByText("Has 2 units")).toBeTruthy();
  expect(within(row("Hilltop Blood Bank")).getByText("Old stock list")).toBeTruthy();
  expect(within(row("Eastside Blood Bank")).getByText("Asking its agent")).toBeTruthy();
  expect(screen.getAllByRole("listitem").map((l) => l.textContent!.match(/\d+ km|Here/)![0])).toEqual(["Here", "4 km", "5 km", "6 km", "9 km"]);
});

test("a place is not called the nearest when somebody nearer did not answer in time", async () => {
  await find();
  tell(answer("riverside", "has", 2));
  tell({ type: "decided", decision: { state: "found", place: "riverside", units: 2, km: 5, unheard: true } });
  expect(screen.getByRole("heading", { name: "Riverside is the nearest that answered in time" })).toBeTruthy();
});

test("the nearest place is announced with its number", async () => {
  await find();
  tell(answer("eastside", "has", 3));
  tell({ type: "decided", decision: { state: "found", place: "eastside", units: 3, km: 4 } });
  expect(screen.getByRole("heading", { name: "Eastside is the nearest" })).toBeTruthy();
  expect(screen.getByText("3 units of AB−, 4 km away")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Call 000 555 0187" }).getAttribute("href")).toBe("tel:0005550187");
  expect(city.highlight).toHaveBeenCalledWith("eastside", 3);
});

test("nobody has it: says so and lists every number, nearest first", async () => {
  await find();
  for (const place of ["northgate", "riverside", "hilltop"] as const) tell(answer(place, "no"));
  tell(answer("eastside", "no", 1));
  tell({ type: "decided", decision: { state: "none" } });
  expect(screen.getByRole("heading").textContent).toContain("Nobody has 2 units of");
  expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["tel:0005550187", "tel:0005550163", "tel:0005550119", "tel:0005550154", "tel:0005550100"]);
  expect(screen.getByText("4 km, only 1 unit")).toBeTruthy();
});

test("agents not answering is never shown as nobody having it", async () => {
  await find();
  tell({ type: "failed", reason: "Today's free allowance is used up." });
  expect(screen.getByRole("heading", { name: "The agents are not answering" })).toBeTruthy();
  expect(screen.getByText(/Today's free allowance is used up\./)).toBeTruthy();
  expect(screen.getAllByRole("link")).toHaveLength(5);
});

test("cancel asks first, then really stops", async () => {
  await find();
  await user.click(screen.getByRole("button", { name: "Cancel request" }));
  expect(finder.cancel).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Keep looking" }));
  expect(screen.getByRole("heading").textContent).toContain("Asking everyone");
  await user.click(screen.getByRole("button", { name: "Cancel request" }));
  await user.click(screen.getByRole("button", { name: "Yes, cancel it" }));
  expect(finder.cancel).toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: "Which blood do you need?" })).toBeTruthy();
});

test("typed words go to this site's agent, which fills the form but does not press", async () => {
  const box = screen.getByLabelText("Or type it");
  expect(box.getAttribute("data-agent-check")).toBe("input");
  await user.type(box, "we need one unit of B negative{Enter}");
  expect(say).toHaveBeenCalledWith("we need one unit of B negative");
  expect(await screen.findByText(/I put 1 unit of B- in the request/)).toBeTruthy();
  act(() => void window.dispatchEvent(new CustomEvent("fill-request", { detail: { group: "B-", units: 1 } })));
  expect(screen.getByRole("button", { name: "B−", pressed: true })).toBeTruthy();
  expect(finder.search).not.toHaveBeenCalled();
});

test("nobody is said to have none when some did not say so", async () => {
  await find();
  tell(answer("eastside", "failed"));
  for (const place of ["northgate", "riverside", "hilltop"] as const) tell(answer(place, "no"));
  tell({ type: "decided", decision: { state: "none" } });
  expect(screen.getByRole("heading").textContent).toContain("Nobody confirmed 2 units of");
});

test("every site is one press away from the hospital's name, in the same list everywhere", () => {
  const list = within(screen.getByLabelText("All sites"));
  expect(list.getAllByRole("link", { hidden: true }).map((a) => a.getAttribute("href"))).toEqual(["l", "n", "e", "r", "reg"].map((s) => `https://${s}.test/?start`));
  expect(list.getByRole("link", { name: /Lakeside Hospital/, hidden: true }).getAttribute("aria-current")).toBe("page");
  expect(list.getByRole("link", { name: /Eastside Blood Bank/, hidden: true }).textContent).toContain("4 km");
});

test("a building opens its site, but never while a request is running", async () => {
  const [sites, go] = city.open.mock.lastCall!;
  expect(sites).toEqual(["lakeside", "northgate", "eastside", "riverside", "register"]); // Hilltop has no website
  go("eastside");
  expect(visit).toHaveBeenCalledWith("https://e.test/?start");
  await find();
  expect(city.open).toHaveBeenLastCalledWith(null, expect.anything());
  expect(screen.queryByLabelText("All sites")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Cancel request" }));
  await user.click(screen.getByRole("button", { name: "Yes, cancel it" }));
  expect(city.open.mock.lastCall![0]).toEqual(sites);
});

const agentsTab = () => screen.getByRole("tab", { name: "Agents" });
const lane = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });

test("the city comes first, and the agents are one press away", async () => {
  expect(screen.getByRole("tab", { name: "City" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.queryByText(/what the agents really do/)).toBeNull();
  await user.click(agentsTab());
  expect(screen.getByText("Press Find blood now and watch what the agents really do.")).toBeTruthy();
  expect(city.rest).toHaveBeenLastCalledWith(true); // nothing is drawn behind it
  await user.click(screen.getByRole("tab", { name: "City" }));
  expect(city.rest).toHaveBeenLastCalledWith(false);
});

test("the agents view shows what each agent is really doing, and its exact messages", async () => {
  await user.click(agentsTab());
  await find();
  expect(lane("Eastside").textContent).toContain("Not asked yet");
  move({ who: "finder", did: "reading" });
  move({ who: "eastside", did: "opening" });
  move({ who: "eastside", did: "asked" });
  move({ who: "eastside", did: "checking" });
  expect(lane("Eastside").textContent).toContain("Checking its own database");
  move({ who: "eastside", did: "replied", ok: true, words: "STOCK eastside AB- 3 0" });
  move({ who: "riverside", did: "silent" });
  expect(lane("Eastside").textContent).toContain("3 units, counted just now");
  expect(lane("Riverside").textContent).toContain("No answer");
});

/** Eastside is asked, its agent asks the AI, and it answers. */
async function asked() {
  await find();
  engine({ kind: "agent", phase: "start", id: "a1", origin: "l.test", agent: "blood_finder" });
  engine({ kind: "remote_call", phase: "start", id: "c1", parent: "a1", origin: "l.test", peerOrigin: "e.test", requestPayload: { user_message: { text: question("AB-", 2) } } });
  engine({ kind: "model_call", phase: "start", id: "m1", parent: "c1", origin: "e.test", model: "deepseek/x", endpoint: "https://ai.test/v1/chat/completions" });
  engine({ kind: "model_call", phase: "end", id: "m1", status: "ok", durationMs: 900, usage: { prompt_tokens: 1300, completion_tokens: 40 } });
  engine({ kind: "remote_call", phase: "end", id: "c1", status: "ok", durationMs: 2900, responsePreview: "STOCK eastside AB- 3 0" });
}
const logRow = (name: RegExp) => screen.getByRole("button", { name });

test("the log lists every request with its answer, and a row opens to the exact data", async () => {
  await user.click(screen.getByRole("tab", { name: "Log" }));
  expect(screen.getByText(/^Press Find blood now. Every request/)).toBeTruthy();
  expect(city.rest).toHaveBeenLastCalledWith(true);
  await asked();
  expect(screen.getByText("1,340")).toBeTruthy();
  const row = logRow(/Lakeside’s finder.*Eastside’s agent.*STOCK eastside AB- 3 0/);
  await user.click(row);
  const data = within(row.closest("li")!);
  expect(data.getByText("Sent").nextSibling!.textContent).toContain(question("AB-", 2));
  expect(data.getByText("Answer").nextSibling!.textContent).toBe("STOCK eastside AB- 3 0");
  await user.click(screen.getByRole("button", { name: "AI" }));
  expect(screen.queryByRole("button", { name: /Lakeside’s finder/ })).toBeNull();
  expect(logRow(/POST \/v1\/chat\/completions/)).toBeTruthy();
});

test("pressing an agent opens the log with only its own requests", async () => {
  await user.click(agentsTab());
  await asked();
  engine({ kind: "remote_fetch", phase: "start", id: "f1", parent: "a1", origin: "l.test", peerOrigin: "r.test", url: "https://r.test/riverside_blood" });
  await user.click(lane("Eastside"));
  expect(screen.getByRole("tab", { name: "Log" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.getByText("Only Eastside’s agent")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Its public agent file" }).getAttribute("href")).toBe("https://e.test/agent-manifest.json");
  expect(screen.queryByText(/Riverside’s site/)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Show everyone" }));
  expect(logRow(/Riverside’s site/)).toBeTruthy();
});

test("a finished search can be watched again, slowly", async () => {
  await user.click(agentsTab());
  await find();
  move({ who: "eastside", did: "asked" });
  move({ who: "eastside", did: "replied", ok: true, words: "STOCK eastside AB- 3 0" });
  expect(screen.queryByRole("button", { name: "Watch again slowly" })).toBeNull();
  tell(answer("eastside", "has", 3));
  tell({ type: "decided", decision: { state: "found", place: "eastside", units: 3, km: 4 } });
  expect(screen.getByText("Eastside is the nearest that has enough. Plain code picks it, not AI.")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Watch again slowly" }));
  expect(lane("Eastside").textContent).toContain("Not asked yet");
  expect(await screen.findByText("Eastside is the nearest that has enough. Plain code picks it, not AI.", {}, { timeout: 3000 })).toBeTruthy();
});

test("it can open with a request already filled in, which never starts a search by itself", async () => {
  cleanup();
  render(<Hospital home="lakeside" first={{ group: "O-", units: 4 }} finder={finder} openCity={async () => city as unknown as City} say={say} addresses={ADDRESSES} newEngine={vi.fn()} joined={null} openRoom={() => Promise.reject(new Error("no switchboard"))} visit={visit} />);
  await act(async () => {});
  expect(screen.getByRole("button", { name: "O−", pressed: true })).toBeTruthy();
  expect(screen.getByText(question("O-", 4))).toBeTruthy();
  expect(finder.search).not.toHaveBeenCalled();
});

const refused: FinderEvent = { type: "replied", answer: { place: "eastside", status: "refused", units: 5, record: 0, reply: "" } };

test("a refused claim: the card says what was said and what the record shows, and the city shows it", async () => {
  await find();
  tell(refused);
  tell(answer("riverside", "has", 3));
  tell({ type: "decided", decision: { state: "found", place: "riverside", units: 3, km: 5 } });
  expect(within(row("Eastside Blood Bank")).getByText("Said 5 units. Its record shows 0. Refused.")).toBeTruthy();
  expect(city.reply).toHaveBeenCalledWith(refused.answer);
  expect(city.highlight).toHaveBeenCalledWith("riverside", 3);
  expect(screen.queryByText(/This is a test/)).toBeNull(); // a real refusal is no test
});

test("a claim that could not be checked says so on its card", async () => {
  await find();
  tell({ type: "replied", answer: { place: "eastside", status: "has", units: 3, unchecked: true, reply: "" } });
  expect(within(row("Eastside Blood Bank")).getByText("Has 3 units, not checked")).toBeTruthy();
});

test("there is no test to switch on without a room, because the server could not give a false number", () => {
  expect(screen.queryByRole("switch")).toBeNull();
});

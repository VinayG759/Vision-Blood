import { ArrowLeft, Building2, Check, CircleHelp, Link, ListChecks, LoaderCircle, MessagesSquare, RotateCcw, Send, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { askCustoms, customsQuestion, isOurs, warns, type CustomsReport } from "../agents/customs";
import { askSite, checkSite, MOST_LETTERS, STEPS, type OutsideEngine, type OutsideReply, type OutsideSite, type Problem } from "../agents/outside";
import "./connect.css";
import { Band, count, Words } from "./parts";

/** What the visitor's building in the city should say. It is never verified, whatever it replies. */
export interface SiteOnMap { state: "ready" | "asking" | "replied" | "silent"; note: string }

export interface ConnectProps {
  /** A fresh engine for each question. */
  newEngine: () => Promise<OutsideEngine>;
  onSite?: (site: SiteOnMap | null) => void;
  onBack: () => void;
  check?: typeof checkSite;
  ask?: typeof askSite;
  customs?: typeof askCustoms;
}

type Stage =
  | { name: "link"; problem?: string }
  | { name: "help" }
  | { name: "checking"; passed: number }
  | { name: "many"; sites: OutsideSite[] }
  | { name: "trouble"; problem: keyof typeof TROUBLE; detail: string }
  | { name: "ready"; site: OutsideSite }
  | { name: "inspecting"; site: OutsideSite }
  | { name: "warned"; site: OutsideSite; report: CustomsReport }
  | { name: "asking"; site: OutsideSite }
  | { name: "reading"; site: OutsideSite; raw: string }
  | { name: "answered"; site: OutsideSite; reply: OutsideReply };

const FULL_ADDRESS = "Paste the full address, starting with https://";
const FIRST_QUESTION = "Do you have 2 units of AB- blood right now?";

/** What went wrong while checking: which of STEPS it stopped, and what to do. */
const TROUBLE = {
  unreachable: { step: 0, title: "We cannot read your site", fix: "Open the link yourself to see that it is up. Then send Access-Control-Allow-Origin: * on its agent files." },
  no_manifest: { step: 1, title: "No agent file found", fix: "Put agent-manifest.json next to the home page." },
  network_invalid: { step: 2, title: "Your agent is not set up correctly", fix: "Correct what is named here. If it is a missing tool, add the tool or remove its name." },
  bridge_missing: { step: 3, title: "Your site has no bridge", fix: "Add actions.bridge to the manifest. The bridge is the page that lets other agents use yours." },
  bridge_silent: { step: 3, title: "Your bridge page never answers", fix: "Load the bridge script on that page. The bridge is the page that lets other agents use yours." },
} satisfies Partial<Record<Problem, { step: number; title: string; fix: string }>>;

const WAY = [[Link, "Link", "Paste your site’s link"], [ListChecks, "Check", "Wait for the ticks, or fix what we name"], [MessagesSquare, "Question", "Read the question. Change it if you like"], [Send, "Ask", "Press Ask"], [Building2, "Reply", "Your building appears with its real reply"]] as const;
const AT = { link: 0, help: 0, checking: 1, many: 1, trouble: 1, ready: 2, inspecting: 3, warned: 3, asking: 3, reading: 4, answered: 4 };

const ERRORS = [
  ["The link does not open", FULL_ADDRESS],
  ["The site is down or blocks other sites", "Allow other sites to read its agent files"],
  ["No agent file found", "Put agent-manifest.json next to the home page"],
  ["The site has several agents", "Pick one from the list we show"],
  ["Its agent uses a tool it never set up", "Add the tool, or remove its name"],
  ["It has actions but no bridge", "Add the bridge address to the manifest"],
  ["The bridge page never answers", "Load the bridge script on that page"],
  ["Agent Customs warns about the site", "Read what it found. You can still ask"],
  ["No reply in 60 seconds", "The site or the AI is slow. Try again"],
  ["It says it cannot help", "It worked. Your site is just not about blood"],
];

export function Connect({ newEngine, onSite, onBack, check = checkSite, ask = askSite, customs = askCustoms }: ConnectProps) {
  const [stage, setStage] = useState<Stage>({ name: "link" });
  const [link, setLink] = useState("");
  const [question, setQuestion] = useState(FIRST_QUESTION);
  const [pick, setPick] = useState(0);
  const [report, setReport] = useState<CustomsReport | null>(null);
  // Each check or question has its own number, so an old one can never speak into a new one.
  const turn = useRef(0);
  const leave = useRef<AbortController>(null);
  useEffect(() => () => { next(); }, []);
  function next(): number {
    leave.current?.abort();
    return ++turn.current;
  }

  function show(stage: Stage, onMap: SiteOnMap | null) {
    setStage(stage);
    onSite?.(onMap);
  }
  function toLink() {
    next();
    show({ name: "link" }, null);
  }

  async function checkIt(address: string) {
    const mine = next();
    setReport(null);
    show({ name: "checking", passed: 0 }, null);
    const result = await check(address, (passed) => { if (mine === turn.current) setStage({ name: "checking", passed }); });
    if (mine !== turn.current) return;
    if (result.ok) return show({ name: "ready", site: { url: result.url, name: result.name, about: result.about } }, { state: "ready", note: "Not verified" });
    const { problem, detail, choices } = result;
    if (problem === "many_networks") {
      setPick(0);
      setStage({ name: "many", sites: choices! });
    } else if (problem === "bad_link" || problem === "not_https") setStage({ name: "link", problem: `${detail} ${FULL_ADDRESS}` });
    else setStage({ name: "trouble", problem, detail });
  }

  /** Agent Customs looks at a site once, before the first question. Only a warning stops the question. */
  async function inspectThenAsk(site: OutsideSite) {
    if (report || isOurs(site.url)) return askIt(site);
    const mine = next();
    const { signal } = (leave.current = new AbortController());
    show({ name: "inspecting", site }, { state: "asking", note: "Being checked, not verified" });
    const found = await newEngine()
      .then((engine) => customs(engine, site.url, signal))
      .catch((): CustomsReport => ({ verdict: "silent", findings: [], more: 0 }));
    if (mine !== turn.current) return;
    setReport(found);
    if (warns(found)) show({ name: "warned", site, report: found }, { state: "ready", note: "Not verified" });
    else await askIt(site);
  }

  async function askIt(site: OutsideSite) {
    const mine = next();
    show({ name: "asking", site }, { state: "asking", note: "Asking, not verified" });
    const replied: SiteOnMap = { state: "replied", note: "Replied, not verified" };
    const reply = await newEngine()
      .then((engine) => ask(engine, site.url, question, (raw) => { if (mine === turn.current) show({ name: "reading", site, raw }, replied); }))
      .catch((e: Error): OutsideReply => ({ raw: "", status: "failed", seconds: 0, reason: e.message }));
    if (mine === turn.current) show({ name: "answered", site, reply }, reply.raw ? replied : { state: "silent", note: "No reply, not verified" });
  }

  // Every button that sends a form has the key "send", so React never turns the button being pressed into it.
  const submit = (run: () => void) => (e: FormEvent) => { e.preventDefault(); run(); };
  const another = <button className="quiet" onClick={toLink}><Link size={21} aria-hidden="true" />Use another link</button>;
  const way = <Way at={AT[stage.name]} />;

  if (stage.name === "help") return <Help onDone={toLink} />;

  if (stage.name === "checking") return (
    <Band tone="plain" title={<Words>Checking your site…</Words>} sub={<Address of={link} />} middle={<Ticks passed={stage.passed} />} actions={another} below={way} />
  );

  if (stage.name === "many") return (
    <Band tone="plain" title={<Words>{`This site has ${stage.sites.length} agents`}</Words>} sub="Which one should we ask?" below={way}
      middle={
        <form id="connect" className="picks" onSubmit={submit(() => void checkIt(stage.sites[pick]!.url))}>
          {stage.sites.map((s, i) => <label key={s.url}><input type="radio" name="agent" checked={i === pick} onChange={() => setPick(i)} /><span><strong>{s.name}</strong><span>{s.about}</span></span></label>)}
        </form>
      }
      actions={<><button key="send" className="main" form="connect">Use this one</button>{another}</>} />
  );

  if (stage.name === "trouble") {
    const { step, title, fix } = TROUBLE[stage.problem];
    return (
      <Band tone="plain" title={<Words>{title}</Words>} sub={<span className="detail">{stage.detail}</span>} below={way}
        middle={<><Ticks passed={step} failed /><p className="fix"><strong>How to fix it:</strong> {fix}</p></>}
        actions={<><button className="main" onClick={() => void checkIt(link)}><RotateCcw size={21} aria-hidden="true" />Check again</button>{another}</>} />
    );
  }

  if (stage.name === "ready") return (
    <Band tone="plain" title={<Words>Ready to ask your site</Words>} sub="This is exactly what we will send. You can change it." below={way}
      middle={
        <form id="connect" className="type" onSubmit={submit(() => void inspectThenAsk(stage.site))}>
          <label>Message<textarea rows={2} maxLength={MOST_LETTERS} value={question} onChange={(e) => setQuestion(e.target.value.replace(/\n/g, " "))} /></label>
          <p>{question.length} of {MOST_LETTERS} characters. Do not add patient details.</p>
          <p className="detail">It goes to {stage.site.name}, at {stage.site.url}</p>
          {report ? <Customs report={report} /> : !isOurs(stage.site.url) && <p className="detail">First, Agent Customs, another team’s agent, checks your site. It gets this message: <strong>“{customsQuestion(stage.site.url)}”</strong></p>}
        </form>
      }
      actions={<><button key="send" className="main" form="connect" disabled={!question.trim()}><Send size={21} aria-hidden="true" />Ask</button>{another}</>} />
  );

  if (stage.name === "inspecting") return (
    <Band tone="plain" title={<Words>Agent Customs is checking your site…</Words>} sub="Another team’s agent. This can take up to 30 seconds." below={way} actions={another}
      middle={<div className="talk"><p className="ours"><strong>We asked Agent Customs</strong>{customsQuestion(stage.site.url)}</p><p className="wait"><LoaderCircle className="spin" size={22} aria-hidden="true" />Waiting for its report</p></div>} />
  );

  if (stage.name === "warned") {
    const { findings, more } = stage.report;
    return (
      <Band tone="plain" title={<Words>Agent Customs warns about this site</Words>} sub={`${saidOf(stage.report)} Your question has not been sent.`} below={way}
        middle={<>
          <ul className="findings">{findings.map((f, i) => <li key={i}><TriangleAlert size={22} aria-hidden="true" /><span><strong>{f.title}</strong><span>{[f.severity, f.where].filter(Boolean).join(", ")}</span></span></li>)}</ul>
          <p className="detail">{more > 0 && <><span>And {more} more.</span> </>}Checked by Agent Customs, another team’s agent. You decide.</p>
        </>}
        actions={<><button className="main" onClick={() => void askIt(stage.site)}><Send size={21} aria-hidden="true" />Ask anyway</button>{another}</>} />
    );
  }

  if (stage.name === "asking" || stage.name === "reading" || stage.name === "answered") {
    const { site } = stage;
    const raw = stage.name === "reading" ? stage.raw : stage.name === "answered" ? stage.reply.raw : "";
    const over = stage.name === "answered";
    const late = over && stage.reply.status === "timed_out";
    const title = raw ? "Your agent replied" : !over ? "Asking your site…" : late ? "No reply in 60 seconds" : "Your agent did not reply";
    return (
      <Band tone="plain" title={<Words key={title}>{title}</Words>} below={way}
        sub={raw ? undefined : !over ? "This can take up to 60 seconds." : late ? "The site or the AI is slow." : <span className="detail">{stage.reply.reason}</span>}
        middle={
          <div className="talk" aria-live="polite">
            {report && <Customs report={report} />}
            <p className="ours"><strong>We asked</strong>{question.trim()}</p>
            {raw ? <p><strong>{new URL(site.url).host}, not verified</strong><span>{raw}</span></p>
              : !over && <p className="wait"><LoaderCircle className="spin" size={22} aria-hidden="true" />Waiting for {new URL(site.url).host}</p>}
            {raw && <p className="reading">{over ? <><Check size={22} strokeWidth={3} aria-hidden="true" />{reading(stage.reply)}</> : <><LoaderCircle className="spin" size={22} aria-hidden="true" />Our agent is reading it…</>}</p>}
          </div>
        }
        actions={over && <>
          {raw ? <button className="main" onClick={() => show({ name: "ready", site }, { state: "ready", note: "Not verified" })}>Ask something else</button>
            : <button className="main" onClick={() => void askIt(site)}><RotateCcw size={21} aria-hidden="true" />Try again</button>}
          {another}
        </>} />
    );
  }

  return (
    <Band tone="plain" title={<Words>Connect your own site</Words>} sub="Any website with its own AI agent. See if our agent can really talk to it." below={way}
      middle={
        <form id="connect" className="type" onSubmit={submit(() => void checkIt(link))}>
          <label>Your site’s link<input type="text" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://your-site.example" autoComplete="url" autoCapitalize="none" spellCheck={false} /></label>
          {stage.name === "link" && stage.problem && <p className="problem" role="alert">{stage.problem}</p>}
          <p className="links">
            <button type="button" onClick={() => setStage({ name: "help" })}><CircleHelp size={19} aria-hidden="true" />Steps and common errors</button>
          </p>
        </form>
      }
      actions={<><button key="send" className="main" form="connect">Check my site</button><button className="quiet" onClick={() => { onSite?.(null); onBack(); }}><ArrowLeft size={21} aria-hidden="true" />Back</button></>} />
  );
}

const SAID = {
  CLEARED: "It cleared this site.",
  CONDITIONS: "It cleared this site, with conditions.",
  HOLD: "It held this site for review.",
  DENIED: "It denied this site entry.",
  INVALID: "It says this site’s files are not in order.",
  RECALLED: "It has recalled this site.",
  could_not: "Agent Customs could not check this site.",
  silent: "Agent Customs did not answer.",
} satisfies Record<CustomsReport["verdict"], string>;
const saidOf = ({ verdict }: CustomsReport) => SAID[verdict];

/** What Agent Customs said, credited. A pass is its opinion, so it never reads as verified. */
function Customs({ report }: { report: CustomsReport }) {
  if (report.verdict === "silent" || report.verdict === "could_not") return <p className="customs">{saidOf(report)}</p>;
  return <p className="customs"><strong>Checked by Agent Customs, another team’s agent</strong>{saidOf(report)}{!warns(report) && " That does not verify it."}</p>;
}

/** Our agent's reading, in words. The site's own words are always shown above it. */
function reading({ status, units, seconds }: OutsideReply): string {
  const time = Math.max(1, Math.round(seconds));
  const works = `It works, in ${time} second${time === 1 ? "" : "s"}.`;
  if (status === "cannot_help") return `${works} Your site just isn’t about blood.`;
  if (status === "no") return `${works} It says it does not have the blood.`;
  if (status === "has") return `${works} It says ${count(units!)}. Nobody has verified this site, so it is never used in an emergency.`;
  return `${works} Our agent found no clear answer in it, so it does not guess.`;
}

const Address = ({ of }: { of: string }) => <span className="detail">{of.trim()}</span>;

/** The five steps on top of the band (Animate UI, Stepper). */
function Way({ at }: { at: number }) {
  return (
    <ol className="way" aria-label="Steps">
      {WAY.map(([Icon, name], i) => <li key={name} className={i < at ? "done" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}><span>{i < at ? <Check size={18} strokeWidth={3} aria-hidden="true" /> : <Icon size={18} aria-hidden="true" />}</span>{name}</li>)}
    </ol>
  );
}

function Ticks({ passed, failed = false }: { passed: number; failed?: boolean }) {
  const look = (i: number): [string, ReactNode] =>
    i < passed ? ["done", <Check className="draw" size={22} strokeWidth={3} aria-hidden="true" />]
    : i > passed ? ["not yet", <span className="dot" aria-hidden="true" />]
    : failed ? ["failed", <X className="draw" size={22} strokeWidth={3} aria-hidden="true" />]
    : ["checking", <LoaderCircle className="spin" size={22} aria-hidden="true" />];
  return (
    <ul className="ticks">
      {STEPS.map((step, i) => {
        const [words, icon] = look(i);
        return <li key={step} className={words === "failed" ? "bad" : words === "not yet" ? "later" : ""}>{icon}<span>{step}</span><span className="hidden">{words}</span></li>;
      })}
    </ul>
  );
}

function Help({ onDone }: { onDone: () => void }) {
  return (
    <Band tone="plain" title={<Words>How to connect your site</Words>} below={
      <div className="help">
        <section>
          <h2>Five steps</h2>
          <ol>{WAY.map(([Icon, name, words], i) => <li key={name}><span><Icon size={22} aria-hidden="true" /></span><p><strong>{i + 1}.</strong> {words}</p></li>)}</ol>
          <button className="main" onClick={onDone}><Link size={21} aria-hidden="true" />Connect my site</button>
        </section>
        <section>
          <h2>If something goes wrong</h2>
          <table>
            <thead><tr><th>What you see</th><th>How to fix it</th></tr></thead>
            <tbody>{ERRORS.map(([see, fix]) => <tr key={see}><td>{see}</td><td>{fix}</td></tr>)}</tbody>
          </table>
        </section>
      </div>
    } />
  );
}

import { ArrowLeft, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { completeKey, forgetKey, savedKey, saveKey, serviceFor, SERVICES } from "../agents/key";
import "./keys.css";
import { Band, Words } from "./parts";

export interface KeysProps {
  /** Why the page opened by itself, such as "Today’s free allowance is used up". */
  reason?: string;
  /** The visitor is finished here: a key was saved, or they went back. */
  onDone: () => void;
}

const host = (router: string) => URL.canParse(router) ? new URL(router).host : "";

export function Keys({ reason, onDone }: KeysProps) {
  const [key, setKey] = useState("");
  const [model, setModel] = useState("");
  const [router, setRouter] = useState("");
  const [saved, setSaved] = useState(savedKey);
  const [deleted, setDeleted] = useState(false);
  const [problem, setProblem] = useState("");

  const known = serviceFor(key);
  const service = router.trim() ? SERVICES.find((s) => s.router === router.trim()) : known;
  const goesTo = host(router.trim() || known?.router || "");

  function save(e: FormEvent) {
    e.preventDefault();
    try {
      saveKey(completeKey({ key, router, model }));
    } catch (error) {
      return setProblem((error as Error).message);
    }
    onDone();
  }

  function remove() {
    forgetKey();
    setSaved(savedKey());
    setDeleted(true);
  }

  const typing = (set: (value: string) => void) => (e: { target: { value: string } }) => { set(e.target.value); setProblem(""); };

  return (
    <Band tone="plain" title={<Words>{reason ?? "Use your own AI key"}</Words>}
      sub={reason ? "To keep going, add your own AI key. It stays in this browser." : "It stays in this browser."}
      middle={
        <form id="own-key" className="type keys" onSubmit={save}>
          <label className="wide">API key<input type="password" data-agent-check="key" value={key} onChange={typing(setKey)} placeholder="Paste your key" autoComplete="off" spellCheck={false} /></label>
          <label>Model (optional)<input type="text" value={model} onChange={typing(setModel)} placeholder={service?.model ?? "Default"} autoComplete="off" autoCapitalize="none" spellCheck={false} /></label>
          <label>Provider URL (optional)<input type="text" inputMode="url" list="ai-services" value={router} onChange={typing(setRouter)} placeholder={known?.router ?? "Default"} autoComplete="off" autoCapitalize="none" spellCheck={false} /></label>
          <datalist id="ai-services">{SERVICES.map((s) => <option key={s.name} value={s.router}>{s.name}</option>)}</datalist>
          {problem ? <p className="wide problem" role="alert">{problem}</p>
            : key.trim() && goesTo ? <p className="wide">This key goes only to {service ? `${service.name}, at ${goesTo}` : goesTo}.</p>
            : saved ? <p className="wide kept"><span>A key for {host(saved.router)} is saved in this browser.</span><button type="button" onClick={remove}><Trash2 size={18} aria-hidden="true" />Delete it</button></p>
            : deleted ? <p className="wide" role="status">The key is deleted from this browser.</p>
            : null}
        </form>
      }
      actions={<>
        <button className="main" type="submit" form="own-key" data-agent-check="key-save">Save and start</button>
        <button className="quiet" type="button" onClick={onDone}><ArrowLeft size={21} aria-hidden="true" />Back</button>
      </>} />
  );
}

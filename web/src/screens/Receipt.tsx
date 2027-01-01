import { ArrowLeft, Bot, CircleHelp, Cpu, Download, Droplet, Printer, User, type LucideIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { asText, BY, NOTES, timeOf, when, type By, type Receipt as Record } from "../agents/receipt";
import "./receipt.css";

const ICONS: { [by in By]: LucideIcon } = { agent: Bot, code: Cpu, person: User, unknown: CircleHelp };

/** One emergency on one sheet of paper. It lies over the page, and only the sheet is printed. */
export function Receipt({ receipt, onClose }: { receipt: Record; onClose: () => void }) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    back.current!.focus();
    return () => opener?.focus();
  }, []);

  return (
    <div className="receipt" role="dialog" aria-modal="true" aria-labelledby="receipt-title" onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <div className="receipt-bar no-print">
        <button className="chip" ref={back} onClick={onClose}><ArrowLeft size={19} aria-hidden="true" />Back</button>
        <button className="chip" onClick={() => save(receipt)}><Download size={19} aria-hidden="true" />Save as a file</button>
        <button className="chip" onClick={() => window.print()}><Printer size={19} aria-hidden="true" />Print</button>
      </div>
      <article className="sheet">
        <p className="sheet-name"><Droplet size={18} aria-hidden="true" />Vision Blood</p>
        <h1 id="receipt-title">Emergency receipt</h1>
        <p className="sheet-result">{receipt.result}</p>
        <dl>
          <div><dt>Hospital</dt><dd>{receipt.hospital}</dd></div>
          <div><dt>Asked for</dt><dd>{receipt.asked}</dd></div>
          <div><dt>Started</dt><dd>{receipt.at === undefined ? "Not recorded" : when(receipt.at)}</dd></div>
        </dl>
        <p className="sheet-from">Times count from {receipt.from}.</p>
        <ol>
          {receipt.lines.map((line, i) => {
            const Icon = ICONS[line.by];
            return <li key={i} className={line.by}><time>{timeOf(line)}</time><span className="by"><Icon size={16} aria-hidden="true" />{BY[line.by]}</span><span>{line.words}</span></li>;
          })}
        </ol>
        <footer>{NOTES.map((note) => <p key={note}>{note}</p>)}</footer>
      </article>
    </div>
  );
}

const two = (n: number) => String(n).padStart(2, "0");

function save(receipt: Record) {
  const at = receipt.at === undefined ? undefined : new Date(receipt.at);
  const name = at ? `-${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}` : "";
  const file = URL.createObjectURL(new Blob([asText(receipt)], { type: "text/plain;charset=utf-8" }));
  Object.assign(document.createElement("a"), { href: file, download: `vision-blood-receipt${name}.txt` }).click();
  URL.revokeObjectURL(file);
}

// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { asText, type Receipt as Record } from "../agents/receipt";
import { Receipt } from "./Receipt";

const user = userEvent.setup();
const onClose = vi.fn();
const receipt: Record = {
  hospital: "Lakeside Hospital", asked: "2 units of AB−", result: "Received from Eastside Blood Bank, 4 km away", at: new Date(2027, 0, 1, 14, 2, 5).getTime(), from: "the press",
  lines: [{ by: "person", after: 0, words: "Find blood was pressed at Lakeside" }, { by: "code", after: 3_900, words: "Eastside was chosen" }, { by: "agent", after: 4_000, words: "Eastside’s agent: has 3 units" }, { by: "unknown", words: "The register’s new count for Eastside" }],
};
beforeEach(() => { vi.clearAllMocks(); render(<Receipt receipt={receipt} onClose={onClose} />); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test("says what was asked for, how it ended, and every line with its time and who did it", () => {
  expect(screen.getByRole("heading", { name: "Emergency receipt" })).toBeTruthy();
  for (const words of ["Lakeside Hospital", "2 units of AB−", receipt.result, "1 January 2027 at 14:02:05"]) expect(screen.getByText(words)).toBeTruthy();
  expect(screen.getAllByRole("listitem").map((l) => l.textContent)).toEqual([
    "0 sPersonFind blood was pressed at Lakeside", "3.9 sPlain codeEastside was chosen", "4 sAgentEastside’s agent: has 3 units", "Not recordedThe register’s new count for Eastside"]);
  expect(screen.getByText(/Made-up places and stock/)).toBeTruthy();
});

test("the printed page has no buttons: all of them are in the part that is not printed", () => {
  const buttons = screen.getAllByRole("button");
  expect(buttons.map((b) => b.textContent)).toEqual(["Back", "Save as a file", "Print"]);
  for (const b of buttons) expect(b.closest(".no-print")).toBeTruthy();
  expect(screen.getByRole("article").querySelector("button, a, .no-print")).toBeNull();
});

test("print opens the browser's print window", async () => {
  const print = vi.spyOn(window, "print").mockImplementation(() => {});
  await user.click(screen.getByRole("button", { name: "Print" }));
  expect(print).toHaveBeenCalledOnce();
});

test("save gives a text file with the same receipt", async () => {
  let file: Blob | undefined, name = "";
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => { file = b; return "blob:x"; }, revokeObjectURL: vi.fn() }));
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { name = this.download; });
  await user.click(screen.getByRole("button", { name: "Save as a file" }));
  expect(name).toBe("vision-blood-receipt-2027-01-01-1402.txt");
  expect(file!.type).toContain("text/plain");
  const bytes = new Uint8Array(await new Promise<ArrayBuffer>((done) => { const r = new FileReader(); r.onload = () => done(r.result as ArrayBuffer); r.readAsArrayBuffer(file!); }));
  expect(new TextDecoder("utf-8", { ignoreBOM: false }).decode(bytes)).toBe(asText(receipt));
  vi.unstubAllGlobals();
});

test("the keyboard starts on Back, and Escape closes", async () => {
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Back" }));
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledOnce();
});

// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { Entry } from "../agents/log";
import type { StampedMove } from "../agents/moves";
import { Agents } from "./Agents";
import { Log } from "./Log";

const ADDRESSES = { lakeside: "https://l.test", eastside: "https://e.test", riverside: "https://r.test" };
afterEach(cleanup);

test("a refused agent keeps its exact words, is never green, and the refusal is said", () => {
  const words = "Eastside’s agent said 5 units. Its own record shows 0. Refused.";
  const moves: StampedMove[] = [{ who: "eastside", did: "replied", ok: true, words: "STOCK eastside O- 5 0", at: 1 }, { who: "eastside", did: "refused", ok: false, words, at: 2 }];
  render(<Agents home="lakeside" group="O-" units={2} moves={moves} over={false} addresses={ADDRESSES} onAgent={vi.fn()} />);
  const lane = screen.getByRole("button", { name: /^Eastside/ });
  expect(lane.className).toContain("refused");
  expect(lane.className).not.toContain("has");
  expect(lane.textContent).toContain("Said 5 units. Its own record shows 0. Refused.");
  expect(screen.getByText(/This works only where there is a record to compare with/)).toBeTruthy();
  expect(document.querySelector("g.refused")).toBeTruthy();
});

test("the log has the checks as their own kind", () => {
  const check: Entry = { id: "c", kind: "check", peer: "eastside", from: "Lakeside’s page", to: "Eastside’s own record", what: "GET /api/bags/eastside", at: 1, took: 80, state: "ok", result: "Said 5, record shows 0: refused" };
  render(<Log home="lakeside" log={[check]} of={null} onAll={vi.fn()} addresses={ADDRESSES} />);
  expect(screen.getByRole("button", { name: "Record checks" })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Lakeside’s page.*Eastside’s own record.*refused/ })).toBeTruthy();
});

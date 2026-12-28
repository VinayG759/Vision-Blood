// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { reportCount } from "./report";

const receipt = (group: string) => window.dispatchEvent(new CustomEvent("count-reported", { detail: { place: "eastside", group, units: 1, minutesAgo: 0 } }));
afterEach(() => vi.useRealTimers());

test("the receipt for this blood group ends it, while the agent is still talking", async () => {
  const say = vi.fn(() => new Promise<string>(() => {}));
  const told = reportCount("AB-", say);
  receipt("AB-");
  expect(await told).toEqual({ place: "eastside", group: "AB-", units: 1, minutesAgo: 0 });
  expect(say).toHaveBeenCalledWith("REPORT: AB-");
});

test("a receipt for another group, or only the agent's word, is not a receipt", async () => {
  let finish!: (words: string) => void;
  const told = reportCount("AB-", () => new Promise((ok) => { finish = ok; }));
  receipt("O+");
  finish("The register has it.");
  await expect(told).rejects.toThrow("did not get");
});

test("an agent that never answers is given up after 20 seconds", async () => {
  vi.useFakeTimers();
  const told = expect(reportCount("AB-", () => new Promise(() => {}))).rejects.toThrow("did not get");
  await vi.advanceTimersByTimeAsync(20_000);
  await told;
});

// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { City } from "../city/city";
import { Hospital } from "../screens/Hospital";
import { Landing } from "./Landing";

const onStart = vi.fn(), say = vi.fn(async () => "Check the request.");
const show = () => render(<Landing onStart={onStart} say={say} />);
const demo = () => within(screen.getByRole("region", { name: "Press once. Both sides move." }));
const wait = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });

beforeEach(() => { onStart.mockClear(); say.mockClear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

test("both buttons open the hospital screen", async () => {
  show();
  const buttons = screen.getAllByRole("button", { name: "Try an emergency" });
  expect(buttons).toHaveLength(2);
  for (const b of buttons) await userEvent.click(b);
  expect(onStart.mock.calls).toEqual([[], []]);
});

test("one box for the organisers' check, and it reaches this site's own agent", async () => {
  const { container } = show();
  expect(container.querySelectorAll('[data-agent-check="input"]')).toHaveLength(1);
  await userEvent.type(screen.getByLabelText("Or type it"), "How much O+ do you have?{Enter}");
  expect(say).toHaveBeenCalledWith("How much O+ do you have?");
  expect(await screen.findByText("Check the request.")).toBeTruthy();
  expect(onStart).not.toHaveBeenCalled();
});

test("when the agent fills in a request, the hospital screen opens with it", () => {
  show();
  act(() => { window.dispatchEvent(new CustomEvent("fill-request", { detail: { ok: true, group: "O-", units: 4 } })); });
  expect(onStart.mock.calls).toEqual([[{ group: "O-", units: 4 }]]);
});

test("that screen has the request set and does not search by itself", async () => {
  const finder = { search: vi.fn(), cancel: vi.fn(), next: vi.fn() };
  render(<Hospital home="lakeside" first={{ group: "O-", units: 4 }} finder={finder} openCity={() => new Promise<City>(() => {})} say={say} addresses={{}} openRoom={() => new Promise(() => {})} joined={null} newEngine={vi.fn()} visit={vi.fn()} />);
  expect(screen.getByRole("button", { name: "O−" }).getAttribute("aria-pressed")).toBe("true");
  expect(document.querySelector("output")!.textContent).toBe("4");
  expect(finder.search).not.toHaveBeenCalled();
});

test("the demo, from the press to on the way, then again", async () => {
  vi.useFakeTimers();
  show();
  const press = (name: string) => act(async () => { demo().getByRole("button", { name }).click(); });
  expect(demo().getAllByText("Not asked yet")).toHaveLength(4);
  expect(screen.getByRole("img", { name: /AB negative is empty/ })).toBeTruthy();
  await press("Find blood now");
  expect(demo().getByText("Asking 4 places")).toBeTruthy();
  expect(demo().getAllByText("Asking now")).toHaveLength(4);
  await wait(1300);
  expect(demo().getByText("Eastside, 4 km")).toBeTruthy();
  expect(demo().getByText("Has 3 units")).toBeTruthy();
  expect(demo().getAllByText("Has 2 units. Further away")).toHaveLength(2);
  expect(demo().getByText("On shift. All quiet")).toBeTruthy();
  await wait(1700);
  expect(demo().getByText("Lakeside needs 2 units of AB−")).toBeTruthy();
  await press("Answer");
  expect(demo().getByText("On the way: 2 units of AB−")).toBeTruthy();
  expect(demo().getByText("We are bringing it")).toBeTruthy();
  expect(screen.queryByRole("img", { name: /AB negative is empty/ })).toBeNull();
  await press("Play again");
  expect(demo().getAllByText("Not asked yet")).toHaveLength(4);
  expect(onStart).not.toHaveBeenCalled();
});

test("by keyboard, the next button is one Tab away after each step", async () => {
  show();
  const find = demo().getByRole("button", { name: "Find blood now" });
  find.focus();
  await userEvent.keyboard("{Enter}");
  const answer = await demo().findByRole("button", { name: "Answer" }, { timeout: 4000 });
  await userEvent.tab();
  expect(document.activeElement).toBe(answer);
});

test("the friend's story is exactly what Vinay approved", () => {
  show();
  const told = within(screen.getByRole("region", { name: "Why I built this" })).getAllByText(/./, { selector: "p" }).slice(0, -1).map((p) => p.textContent).join(" ");
  expect(told).toBe("Six years ago, my friend met with an accident. We carried him to a nearby hospital. He had lost a lot of blood, and he needed AB negative. It was a small hospital, and it did not have enough in reserve. The hospital started contacting other hospitals. The blood did not come in time. He was no more. Vision Blood asks every connected place at the same moment, so that search does not use up the time a patient has.");
});

test("one main title, and every part has its own", () => {
  show();
  expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent!.trim())).toEqual(["Finds the blood a hospital does not have."]);
  expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(6);
  for (const a of screen.getAllByRole("link").filter((l) => l.getAttribute("href")!.startsWith("#"))) expect(document.querySelector(a.getAttribute("href")!)).toBeTruthy();
});

test("what is not built says so, and the places are made up", () => {
  show();
  expect(screen.getByText(/^Not built yet\./)).toBeTruthy();
  expect(screen.getByText("Vision Blood. All places and stock are made up.")).toBeTruthy();
});

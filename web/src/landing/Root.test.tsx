// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PlaceId } from "../data/places";
import { opens, Root, type Need } from "./Root";

const Landing = ({ onStart }: { onStart: (first?: Need) => void }) => <><button onClick={() => onStart()}>Try an emergency</button><button onClick={() => onStart({ group: "O-", units: 4 })}>typed</button></>;
const App = ({ first }: { first?: Need }) => <p>app {first ? `${first.units} ${first.group}` : "as usual"}</p>;
const show = async (site: PlaceId) => { render(<Root site={site} landing={Landing} app={App} />); await act(async () => {}); };
const press = (name: string) => act(async () => { screen.getByRole("button", { name }).click(); });
/** jsdom goes back a moment later, as a browser does. */
const go = (by: number) => act(async () => { const there = new Promise((done) => addEventListener("popstate", done, { once: true })); history.go(by); await there; });

beforeEach(() => { history.replaceState(null, "", "/"); window.scrollTo = vi.fn() as typeof window.scrollTo; });
afterEach(cleanup);

test.each(["", "?utm_source=mail"])("only Lakeside opens with the landing page (%s)", (search) => {
  const first = (["lakeside", "northgate", "eastside", "riverside", "register"] as PlaceId[]).map((site) => opens(site, search));
  expect(first).toEqual(["landing", "app", "app", "app", "app"]);
});

test.each(["?start", "?desk", "?room=abcd1234&visit=v1", "?desk&room=abcd1234&visit=v1"])("%s goes straight to the app on every site", (search) => {
  for (const site of ["lakeside", "northgate", "eastside", "riverside", "register"] as PlaceId[]) expect(opens(site, search)).toBe("app");
});

test("press, back and forward, without a reload", async () => {
  await show("lakeside");
  await press("Try an emergency");
  expect(location.search).toBe("?start");
  expect(screen.getByText("app as usual")).toBeTruthy();
  await go(-1);
  expect(location.search).toBe("");
  expect(screen.getByRole("button", { name: "Try an emergency" })).toBeTruthy();
  await go(1);
  expect(screen.getByText("app as usual")).toBeTruthy();
});

test("a typed request goes along, and a later plain press starts without it", async () => {
  await show("lakeside");
  await press("typed");
  expect(screen.getByText("app 4 O-")).toBeTruthy();
  await go(-1);
  await press("Try an emergency");
  expect(screen.getByText("app as usual")).toBeTruthy();
});

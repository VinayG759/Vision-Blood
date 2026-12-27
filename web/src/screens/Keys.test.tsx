// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { forgetKey, savedKey, saveKey } from "../agents/key";
import { Keys } from "./Keys";

const user = userEvent.setup();
const done = vi.fn();
const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const save = () => screen.getByRole("button", { name: "Save and start" });
beforeEach(() => done.mockClear());
afterEach(() => { cleanup(); forgetKey(); });

test("says why it opened, and marks the parts the judges' checker looks for", () => {
  render(<Keys reason="Today’s free allowance is used up" onDone={done} />);
  expect(screen.getByRole("heading", { name: "Today’s free allowance is used up" })).toBeTruthy();
  expect(screen.getByText("To keep going, add your own AI key. It stays in this browser.")).toBeTruthy();
  expect(field("API key").type).toBe("password");
  expect(field("API key").getAttribute("data-agent-check")).toBe("key");
  expect(save().getAttribute("data-agent-check")).toBe("key-save");
});

test("opened from the menu, it does not say the allowance is used up", () => {
  render(<Keys onDone={done} />);
  expect(screen.getByRole("heading", { name: "Use your own AI key" })).toBeTruthy();
});

test("shows where a recognised key will go before it is saved", async () => {
  render(<Keys onDone={done} />);
  await user.type(field("API key"), "gsk_made_up");
  expect(screen.getByText("This key goes only to Groq, at api.groq.com.")).toBeTruthy();
  expect(field("Model (optional)").placeholder).toBe("openai/gpt-oss-120b");
  await user.click(save());
  expect(savedKey()).toEqual({ key: "gsk_made_up", router: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-120b" });
  expect(done).toHaveBeenCalledTimes(1);
});

test("a typed address wins, and is the one shown", async () => {
  render(<Keys onDone={done} />);
  await user.type(field("API key"), "gsk_made_up");
  await user.type(field("Provider URL (optional)"), "https://ai.example/v1");
  expect(screen.getByText("This key goes only to ai.example.")).toBeTruthy();
});

test("an unknown key is not saved until its address is given", async () => {
  render(<Keys onDone={done} />);
  await user.type(field("API key"), "sk-abc");
  await user.click(save());
  expect(screen.getByRole("alert").textContent).toBe("We cannot tell which AI service this key is for. Enter its address.");
  expect(savedKey()).toBeNull();
  expect(done).not.toHaveBeenCalled();
});

test("a saved key can be seen to exist, and deleted, without showing it", async () => {
  saveKey({ key: "gsk_made_up", router: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-120b" });
  render(<Keys onDone={done} />);
  expect(screen.getByText("A key for api.groq.com is saved in this browser.")).toBeTruthy();
  expect(document.body.innerHTML).not.toContain("gsk_made_up");
  await user.click(screen.getByRole("button", { name: "Delete it" }));
  expect(savedKey()).toBeNull();
  expect(screen.getByText("The key is deleted from this browser.")).toBeTruthy();
  expect(done).not.toHaveBeenCalled();
});

test("Back leaves without saving", async () => {
  render(<Keys onDone={done} />);
  await user.type(field("API key"), "gsk_made_up");
  await user.click(screen.getByRole("button", { name: "Back" }));
  expect(done).toHaveBeenCalledTimes(1);
  expect(savedKey()).toBeNull();
});

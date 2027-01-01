import { describe, expect, it } from "vitest";
import { checkClaim, question, readStockLines, inWords, type Answer } from "./reply";

describe("question", () => {
  it("asks one plain question, with nothing after it that an AI could leave out", () => {
    expect(question("AB-", 2)).toBe(
      "Do you have 2 units of AB- blood now?",
    );
  });
  it("fits the 140 characters a partner accepts", () => {
    expect(question("AB+", 10).length).toBeLessThanOrEqual(140);
  });
});

describe("readStockLines", () => {
  const read = (reply: string, from: "eastside" | "register" = "eastside") => readStockLines(from, "AB-", 2, reply);

  it("reads enough fresh stock as has", () => {
    expect(read("STOCK eastside AB- 3 1\nWe have it.")).toEqual([
      expect.objectContaining({ place: "eastside", status: "has", units: 3 }),
    ]);
  });
  it("says no when there is not enough", () => expect(read("STOCK eastside AB- 1 1")[0]).toMatchObject({ status: "no", units: 1 }));
  it("does not trust stock over 24 hours old", () => {
    expect(read("STOCK eastside AB- 3 30")[0]?.status).toBe("old");
    expect(read("STOCK eastside AB- 3 24")[0]?.status).toBe("has");
  });
  it("does not accept another blood group", () => expect(read("STOCK eastside AB+ 4 1")[0]?.status).toBe("unclear"));
  it("does not let a site speak for another place", () => expect(read("STOCK riverside AB- 9 1")).toEqual([
    expect.objectContaining({ place: "eastside", status: "unclear", units: 0 }),
  ]));
  it("lets only the register speak for Hilltop", () => {
    expect(read("STOCK hilltop AB- 2 1", "register")[0]).toMatchObject({ place: "hilltop", status: "has" });
    expect(read("STOCK hilltop AB- 2 1")[0]?.status).toBe("unclear");
    expect(read("STOCK eastside AB- 9 1", "register")[0]).toMatchObject({ place: "hilltop", status: "unclear" });
  });
  it("calls loose words unclear, never has", () => expect(read("Yes, plenty!")[0]?.status).toBe("unclear"));
  it("calls two different answers for one place unclear", () => {
    expect(read("STOCK eastside AB- 3 1\nSTOCK eastside AB- 0 1")[0]?.status).toBe("unclear");
  });
  it("accepts a real minus sign, markdown and capitals", () => {
    expect(read("**STOCK Eastside AB− 3 1**")[0]).toMatchObject({ status: "has", units: 3 });
  });
  it("does not misread a decimal or negative number", () => {
    expect(read("STOCK eastside AB- 3.5 1")[0]?.status).toBe("unclear");
    expect(read("STOCK eastside AB- -3 1")[0]?.status).toBe("unclear");
  });
  it("keeps the reply for the screen", () => expect(read("Yes, plenty!")[0]?.reply).toBe("Yes, plenty!"));
});

describe("inWords", () => {
  it("turns the line agents send each other into a sentence for a person", () => {
    expect(inWords("STOCK eastside O+ 8 0")).toBe("Eastside Blood Bank has 8 units of O+, counted just now.");
    expect(inWords("**STOCK hilltop AB- 1 1**")).toBe("Hilltop Blood Bank has 1 unit of AB−, counted 1 hour ago.");
    expect(inWords("STOCK eastside AB- 3 5\nI cannot report 50.")).toBe("Eastside Blood Bank has 3 units of AB−, counted 5 hours ago.\nI cannot report 50.");
  });
  it("leaves other words, and a place we do not know, as they are", () => {
    for (const words of ["We have 8 units of O+.", "STOCK moon O+ 8 0"]) expect(inWords(words)).toBe(words);
  });
});

describe("checkClaim", () => {
  const says = (units: number): Answer => ({ place: "eastside", status: "has", units, reply: "" });
  const verdict = (units: number, need: number, before?: number, now?: number) => { const a = checkClaim(says(units), need, before, now); return [a.status, a.units, a.record, a.unchecked]; };
  it("believes a claim up to what the record shows", () => {
    expect(verdict(3, 2, 3, 3)).toEqual(["has", 3, 3, undefined]);
    expect(verdict(2, 2, 3, 3)).toEqual(["has", 2, 3, undefined]);
  });
  it("refuses more than the record ever showed, even by one unit", () => {
    expect(verdict(4, 2, 3, 3)).toEqual(["refused", 4, 3, undefined]);
    expect(verdict(5, 2, undefined, 0)).toEqual(["refused", 5, 0, undefined]);
  });
  it("takes the record of now when blood left after the press", () => {
    expect(verdict(3, 2, 3, 1)).toEqual(["no", 1, 1, undefined]);
    expect(verdict(3, 2, 3, 2)).toEqual(["has", 2, 2, undefined]);
  });
  it("believes blood that came back after the press", () => expect(verdict(3, 2, 1, 3)).toEqual(["has", 3, 3, undefined]));
  it("falls back on the record at the press, and says when there is none at all", () => {
    expect(verdict(5, 2, 0, undefined)).toEqual(["refused", 5, 0, undefined]);
    expect(verdict(5, 2)).toEqual(["has", 5, undefined, true]);
  });
});

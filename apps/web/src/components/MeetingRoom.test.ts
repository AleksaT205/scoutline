import { describe, expect, it } from "vitest";
import { pauseBeforeSend } from "./MeetingRoom";

describe("pause before a spoken message is sent", () => {
  it("waits longer when the sentence is clearly not finished", () => {
    expect(pauseBeforeSend("Scout, nađi mi leadove iz Švajcarske i")).toBe(5000);
    expect(pauseBeforeSend("Hoću da vidim tendere koji su, ")).toBe(5000);
    expect(pauseBeforeSend("pitanje je šta radimo ako")).toBe(5000);
    expect(pauseBeforeSend("zanima me šta")).toBe(3800); // kratko: verovatno tek počinješ
  });
  it("normal pause for a finished sentence", () => {
    expect(pauseBeforeSend("Scout, koji je najbolji lead danas")).toBe(2800);
    expect(pauseBeforeSend("da")).toBe(5000); // „da…“ često ide dalje
    expect(pauseBeforeSend("može, uradi to")).toBe(3800);
  });
});

import { describe, expect, it } from "vitest";
import { SAVED_KEY, savedByLabel } from "./saved";

describe("saved leads", () => {
  it("tells agents from people", () => {
    expect(savedByLabel("Scout (agent) for Ana")).toEqual({ name: "Scout", agent: true });
    expect(savedByLabel("Ana Petrović")).toEqual({ name: "Ana Petrović", agent: false });
    expect(savedByLabel(null)).toEqual({ name: "Someone", agent: false });
  });
  it("asks the server only for saved leads, newest first", () => {
    expect(SAVED_KEY).toContain("saved=1");
    expect(SAVED_KEY).toContain("sort=saved");
    expect(SAVED_KEY).toContain("status=all");
  });
});

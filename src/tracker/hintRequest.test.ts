import { describe, expect, it } from "vitest";
import { hintCostPoints, planHintRequest } from "./hintRequest";

describe("hintCostPoints", () => {
  it("matches Archipelago get_hint_cost", () => {
    expect(hintCostPoints(10, 3)).toBe(1);
    expect(hintCostPoints(10, 491)).toBe(49);
    expect(hintCostPoints(0, 100)).toBe(0);
    expect(hintCostPoints(10, 0)).toBe(0);
  });
});

describe("planHintRequest", () => {
  it("sends CreateHints when a scout or received packet revealed the check", () => {
    const plan = planHintRequest({
      itemName: "E2E Mystery Relic",
      knownChecks: [{ locationId: 102, findingPlayer: 1, found: false, source: "scout" }],
    });
    expect(plan).toEqual({
      kind: "createHints",
      packets: [{ cmd: "CreateHints", locations: [102], player: 1 }],
    });
  });

  it("sends !hint when no check is known", () => {
    const plan = planHintRequest({ itemName: "E2E Mystery Relic", knownChecks: [] });
    expect(plan).toEqual({
      kind: "sayHint",
      packet: { cmd: "Say", text: "!hint E2E Mystery Relic" },
      text: "!hint E2E Mystery Relic",
    });
  });

  it("sends !hint when the only known checks already came from hints", () => {
    const plan = planHintRequest({
      itemName: "E2E Item",
      knownChecks: [{ locationId: 100, findingPlayer: 1, found: false, source: "hint" }],
    });
    expect(plan.kind).toBe("sayHint");
  });
});

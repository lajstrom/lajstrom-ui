import { describe, expect, it } from "vitest";

import { BuildingError, built, fileBytes, whileBuilding } from "./browse";
import { ApiError } from "./client";

describe("a layer the server reads in the background (202)", () => {
  it("turns the 202 answer into a BuildingError, and lets any other through", () => {
    expect(() => built({ state: "building" })).toThrow(BuildingError);
    expect(built({ entries: [] })).toEqual({ entries: [] });
    expect(built(null)).toBeNull();
  });
  it("asks again every retryAfter while it is read, and as any query otherwise", () => {
    const b = new BuildingError(5);
    expect(whileBuilding.retry(100, b)).toBe(true);
    expect(whileBuilding.retry(720, b)).toBe(false);
    expect(whileBuilding.retryDelay(3, b)).toBe(5000);
    expect(whileBuilding.retry(0, new ApiError(404, "NOT_FOUND", "no", true, null, null))).toBe(false);
    expect(whileBuilding.retry(0, new Error("network"))).toBe(true);
    expect(whileBuilding.retry(1, new Error("network"))).toBe(false);
  });
  it("saves no file of a 202: it says when to try again", () => {
    expect(() => fileBytes({ accepted: 12 })).toThrow(/12 seconds/);
    expect(fileBytes({ bytes: new Uint8Array([1]) })).toEqual(new Uint8Array([1]));
  });
});

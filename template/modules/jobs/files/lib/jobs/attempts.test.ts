/* template-owned (module jobs). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
import { describe, expect, it } from "vitest";
import { failureOutcome, MAX_INT4 } from "./attempts";
import { MAX_ATTEMPTS } from "./constants";

describe("een mislukte poging", () => {
  it("telt er één bij op en komt terug zolang het maximum niet bereikt is", () => {
    expect(failureOutcome(0)).toEqual({ attempts: 1, final: false });
    expect(failureOutcome(MAX_ATTEMPTS - 2)).toEqual({ attempts: MAX_ATTEMPTS - 1, final: false });
  });

  it("is definitief bij de laatste poging", () => {
    expect(failureOutcome(MAX_ATTEMPTS - 1)).toEqual({ attempts: MAX_ATTEMPTS, final: true });
    expect(failureOutcome(MAX_ATTEMPTS + 3).final).toBe(true);
  });

  it("is meteen definitief als opnieuw proberen geen zin heeft, met het echte aantal pogingen", () => {
    expect(failureOutcome(0, true)).toEqual({ attempts: 1, final: true });
    expect(failureOutcome(2, true)).toEqual({ attempts: 3, final: true });
  });

  it("levert nooit een getal dat niet in een integer-kolom past", () => {
    for (const value of [Number.MAX_SAFE_INTEGER, MAX_INT4, MAX_INT4 + 1, Number.POSITIVE_INFINITY, Number.NaN, -5, 2.7]) {
      const { attempts } = failureOutcome(value);
      expect(Number.isInteger(attempts), String(value)).toBe(true);
      expect(attempts, String(value)).toBeGreaterThanOrEqual(1);
      expect(attempts, String(value)).toBeLessThanOrEqual(MAX_INT4);
    }
  });
});

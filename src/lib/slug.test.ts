import { describe, expect, it } from "vitest";
import { toSlug } from "./slug";

describe("toSlug", () => {
  it("turns a sentence into a hyphenated lowercase slug", () => {
    expect(toSlug("Discovering the meaning of Eklesia")).toBe(
      "discovering-the-meaning-of-eklesia",
    );
  });

  it("leaves an already valid slug unchanged", () => {
    expect(toSlug("identity-in-christ")).toBe("identity-in-christ");
  });

  it("drops accents, punctuation and stray separators", () => {
    expect(toSlug("  Grace & Freedom: Été!  ")).toBe("grace-and-freedom-ete");
  });
});

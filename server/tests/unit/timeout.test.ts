import { describe, expect, it } from "vitest";
import { withTimeout } from "../../src/lib/timeout.js";

describe("withTimeout", () => {
  it("returns the value when the work finishes in time", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 100)).resolves.toBe("ok");
  });

  it("rejects when the work takes too long", async () => {
    const slow = new Promise<string>((resolve) => setTimeout(() => resolve("late"), 200));

    await expect(withTimeout(slow, 20)).rejects.toThrow("Timed out after 20 ms");
  });

  it("passes through the original error when the work fails first", async () => {
    await expect(withTimeout(Promise.reject(new Error("original")), 100)).rejects.toThrow(
      "original",
    );
  });
});

import { describe, expect, it } from "vitest";
import { APP_NAME } from "./config";

describe("config", () => {
  it("exposes the app name", () => {
    expect(APP_NAME).toBe("Ask Kevin");
  });
});

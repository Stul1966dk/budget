import { describe, expect, it } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import { classifyApiKeyError } from "./apiKeyStatus";

const apiError = (status: number) => Anthropic.APIError.generate(status, { error: { message: "x" } }, "x", new Headers());

describe("classifyApiKeyError", () => {
  it("advarer kun, når nøglen selv er problemet", () => {
    expect(classifyApiKeyError(apiError(401))).toBe("rejected");
    expect(classifyApiKeyError(apiError(403))).toBe("rejected");
    expect(classifyApiKeyError(apiError(429))).toBe("unknown");
    expect(classifyApiKeyError(apiError(529))).toBe("unknown");
    expect(classifyApiKeyError(new Error("netværk"))).toBe("unknown");
  });
});

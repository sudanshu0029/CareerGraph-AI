import { AxiosError, AxiosHeaders } from "axios";
import { describe, expect, it } from "vitest";
import { toApiError } from "./client.ts";

function failure(status: number, detail: string) {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError("Request failed", "ERR_BAD_RESPONSE", config, undefined, {
    status, data: { detail }, statusText: "Error", headers: {}, config,
  });
}

describe("FastAPI error messages", () => {
  it("distinguishes unsupported roles from corrupt resume files", () => {
    expect(toApiError(failure(400, "Invalid target role"), "resume").kind).toBe("bad_request");
    expect(toApiError(failure(400, "Could not read this resume"), "resume").kind).toBe("resume_parse");
  });
  it("keeps backend quota guidance available", () => {
    const error = toApiError(failure(503, "Gemini quota reached. Try later."), "copilot");
    expect(error.kind).toBe("quota");
    expect(error.detail).toContain("Try later");
  });
  it("does not advise blindly retrying an interview answer after timeout", () => {
    expect(toApiError(new AxiosError("Timeout", "ECONNABORTED"), "interview").message).toContain("report before retrying");
  });
});

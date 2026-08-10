import { describe, expect, test } from "bun:test";
import { readCredential } from "../src/credentials.js";

describe("credential file input", () => {
  test("reads and trims an exact file credential", () => {
    const value = readCredential(
      "SERVICE_TOKEN",
      { SERVICE_TOKEN_FILE: "/run/secrets/SERVICE_TOKEN" },
      (path) => {
        expect(path).toBe("/run/secrets/SERVICE_TOKEN");
        return "  file-secret-placeholder\n";
      },
    );
    expect(value).toBe("file-secret-placeholder");
  });

  test("rejects ambiguous direct and file inputs", () => {
    expect(() =>
      readCredential(
        "SERVICE_TOKEN",
        {
          SERVICE_TOKEN: "direct-placeholder",
          SERVICE_TOKEN_FILE: "/run/secrets/SERVICE_TOKEN",
        },
        () => "file-placeholder",
      ),
    ).toThrow("mutually exclusive");
  });

  test("rejects an empty credential file", () => {
    expect(() =>
      readCredential(
        "SERVICE_TOKEN",
        { SERVICE_TOKEN_FILE: "/run/secrets/SERVICE_TOKEN" },
        () => "\n",
      ),
    ).toThrow("empty credential");
  });
});

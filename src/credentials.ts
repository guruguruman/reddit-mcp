import { readFileSync } from "node:fs";

type CredentialEnvironment = Record<string, string | undefined>;
type CredentialFileReader = (path: string) => string;

export function readCredential(
  name: string,
  environment: CredentialEnvironment = Bun.env,
  readFile: CredentialFileReader = (path) => readFileSync(path, "utf8"),
): string | undefined {
  const directValue = environment[name]?.trim();
  const filePath = environment[`${name}_FILE`]?.trim();
  if (directValue && filePath) {
    throw new Error(`${name} and ${name}_FILE are mutually exclusive.`);
  }
  if (directValue) return directValue;
  if (!filePath) return undefined;

  const fileValue = readFile(filePath).trim();
  if (!fileValue) {
    throw new Error(`${name}_FILE points to an empty credential.`);
  }
  return fileValue;
}

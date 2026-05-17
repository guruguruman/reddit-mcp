import { RedditClient } from "../client.js";
import { GetInputSchema, GetResultSchema } from "../schemas.js";

export async function getTool(input: unknown, client = new RedditClient()) {
  return GetResultSchema.parse(await client.get(GetInputSchema.parse(input)));
}

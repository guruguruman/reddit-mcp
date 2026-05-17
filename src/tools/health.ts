import { RedditClient } from "../client.js";
import { HealthInputSchema, HealthResultSchema } from "../schemas.js";

export async function healthTool(input: unknown, client = new RedditClient()) {
  HealthInputSchema.parse(input ?? {});
  return HealthResultSchema.parse(await client.health());
}

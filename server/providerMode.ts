import { isConfigured } from "./domain";

export type CheapDataHubMode = "mock" | "live";

export function getCheapDataHubMode(
  apiKey = process.env.CHEAPDATAHUB_API_KEY,
  requestedMode = process.env.CHEAPDATAHUB_MODE,
): CheapDataHubMode {
  if (requestedMode?.trim().toLowerCase() === "mock") return "mock";
  return isConfigured(apiKey) ? "live" : "mock";
}

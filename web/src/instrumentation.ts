import { isUnset } from "./server/settings.ts";

/** Next.js calls this once before the server takes requests, and does not start when it throws. */
export function register(): void {
  if (process.env.NODE_ENV === "production" && isUnset(process.env.PAYLOAD_SECRET)) {
    throw new Error("PAYLOAD_SECRET is empty or still the one from .env.example, so anybody could sign in as anybody. Put a long random text there, for example from: openssl rand -hex 32");
  }
}

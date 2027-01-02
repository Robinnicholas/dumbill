// What the settings in .env allow. Messages name the setting and never show what is in it.

/** Databases that hold made-up data only: gym_demo, and gym_demo_test with anything after it for the tests. */
export const DEMO_DATABASES = /^gym_demo(_test(_\w+)?)?$/;
export const TEST_DATABASES = /^gym_demo_test(_\w+)?$/;

/** Whether this database address leads to this machine. Reads it the way the Postgres driver does. */
export function isLocal(uri: string): boolean {
  if (!URL.canParse(uri)) return false;
  const { hostname, searchParams } = new URL(uri);
  const host = searchParams.get("host") || decodeURIComponent(hostname) || process.env.PGHOST || "localhost";
  // A path is a socket, which is always on this machine.
  return host.startsWith("/") || ["localhost", "127.0.0.1", "[::1]", "::1"].includes(host);
}

/** Why the database at this address is not the demo's, or null when it is. */
export function whyNotDemo(uri: string | undefined): string | null {
  if (!uri || !URL.canParse(uri)) return "DATABASE_URI is not a database address.";
  if (!DEMO_DATABASES.test(new URL(uri).pathname.slice(1))) return "the database is not gym_demo or one of the gym_demo_test databases.";
  return isLocal(uri) ? null : "the database is not on this machine.";
}

/** True for a setting that was left empty, or as .env.example has it. */
export function isUnset(value: string | undefined): boolean {
  return !value?.trim() || value.startsWith("change-me");
}

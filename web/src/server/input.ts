// Checks on what arrives from the browser. Each returns the clean value or refuses with a plain reason.

/** A request the server will not carry out. The message is shown to the person at the screen. */
export class Refused extends Error {
  status: number;

  constructor(status: 400 | 401 | 403 | 404 | 409, message: string) {
    super(message);
    this.status = status;
  }
}

export function record(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new Refused(400, "Nothing was sent.");
  return body as Record<string, unknown>;
}

export function text(value: unknown, what: string, max = 200): string {
  if (typeof value !== "string" || !value.trim()) throw new Refused(400, `${what} is needed.`);
  if (value.length > max) throw new Refused(400, `${what} is too long.`);
  return value.trim();
}

export function optionalText(value: unknown, what: string, max = 200): string | undefined {
  return value === undefined || value === null || value === "" ? undefined : text(value, what, max);
}

export function whole(value: unknown, what: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new Refused(400, `${what} must be a whole number from ${min} to ${max}.`);
  }
  return value;
}

export function oneOf<T extends string>(value: unknown, what: string, options: readonly T[]): T {
  if (typeof value !== "string" || !options.includes(value as T)) throw new Refused(400, `${what} is not one of the choices.`);
  return value as T;
}

export function flag(value: unknown): boolean {
  return value === true;
}

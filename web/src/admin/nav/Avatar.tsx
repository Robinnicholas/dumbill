import type { ServerProps } from "payload";

/** The signed-in person's initials, which link to their account. Nothing is fetched from elsewhere. */
export function Avatar({ user }: ServerProps) {
  const words = String(user?.name ?? "").trim().split(/\s+/);
  const initials = [words[0], words.length > 1 ? words[words.length - 1] : ""].map((word) => [...word][0] ?? "").join("");
  return (
    <span className="gym-avatar" title={user?.name}>
      {initials.toUpperCase()}
    </span>
  );
}

/** What was typed, with single spaces, so that "arjun  nair" still finds Arjun Nair. */
export function tidySearch(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

/** The digits to look for in a phone number, or null when a name was typed. Phones are stored as ten digits, without +91. */
export function phoneDigits(text: string): string | null {
  if (/\p{L}/u.test(text)) return null;
  return text.replace(/\D/g, "").slice(-10) || null;
}

/** Every typed word starts a word of the name, or the typed digits are part of the phone. "imran" finds Imran, not Simran. */
export function isMatch(person: { name: string; phone: string }, text: string): boolean {
  const digits = phoneDigits(text);
  if (digits) return person.phone.includes(digits);
  const name = ` ${person.name.toLowerCase()}`;
  return /\p{L}/u.test(text) && tidySearch(text).toLowerCase().split(" ").every((word) => name.includes(` ${word}`));
}

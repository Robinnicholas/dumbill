/**
 * A whole number as people type it: "1500", "1,500" or "1,00,000", with or without a rupee sign.
 * Null for anything else, such as "-100", "1000.50" or "1,5". It is never guessed into another number.
 */
export function wholeNumber(text: string): number | null {
  const typed = text.trim().replace(/^₹\s*/, "");
  if (!/^(\d+|\d{1,3}(,\d{2,3})*,\d{3})$/.test(typed)) return null;
  const value = Number(typed.replaceAll(",", ""));
  return Number.isSafeInteger(value) ? value : null;
}

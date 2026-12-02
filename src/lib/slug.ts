// Turns whatever an admin typed into the URL-safe form the journey pages look
// up: "Discovering the meaning of Eklesia" -> "discovering-the-meaning-of-eklesia".
// A slug with spaces or capitals reaches the page URL-encoded and never
// matches the stored value, so the journey 404s.
export function toSlug(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

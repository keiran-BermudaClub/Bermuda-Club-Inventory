/** "amazon.com" → "https://amazon.com/"; returns null for blank, throws for nonsense. */
export function normaliseWebsite(input: string, what = "website address"): string | null {
  const value = input.trim();
  if (!value) return null;
  const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withScheme);
    if (!url.hostname.includes(".")) throw new Error();
    return url.toString();
  } catch {
    throw new Error(`That ${what} doesn't look right. Try something like amazon.com.`);
  }
}

/** "https://www.amazon.com/dp/123" → "amazon.com" */
export function displayHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

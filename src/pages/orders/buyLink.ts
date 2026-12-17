import { supabase } from "../../lib/supabase";
import { normaliseWebsite } from "../../lib/urls";
import { amazonCode, amazonProductUrl, findLink, isAmazonShareLink } from "../../lib/weeklyOrder";

/** Asks our server function which product a short a.co link means. Null if it can't tell. */
async function lookUpShareLink(url: string): Promise<string | null> {
  const { data, error } = await supabase!.functions.invoke("amazon-link", { body: { url } });
  return !error && typeof data?.code === "string" ? data.code : null;
}

/**
 * Tidies whatever was pasted into a link worth keeping:
 * an Amazon product becomes its plain product page (amazon.com/dp/…), short
 * links are looked up, and text around a link is dropped. A short link that
 * can't be looked up is kept as it is, since it still opens the right page.
 */
export async function resolveBuyLink(input: string): Promise<string | null> {
  const url = findLink(input) ?? normaliseWebsite(input, "link");
  if (!url) return null;
  const code = amazonCode(url) ?? (isAmazonShareLink(url) ? await lookUpShareLink(url) : null);
  return code ? amazonProductUrl(code) : url;
}

/** Like resolveBuyLink, but only accepts an Amazon product, for the cart. */
export async function resolveProductLink(input: string): Promise<string> {
  const url = await resolveBuyLink(input);
  if (!url) throw new Error("Paste the product's link first.");
  if (amazonCode(url)) return url;
  if (isAmazonShareLink(url)) {
    throw new Error(
      "Couldn't look up that short link. Open it, tap the address at the top of the screen, copy the long address, and paste that instead.",
    );
  }
  throw new Error("That link isn't an Amazon product page. Open the product itself on Amazon, then copy its link.");
}

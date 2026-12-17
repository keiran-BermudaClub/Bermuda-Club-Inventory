import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { Dialog } from "../../components/Dialog";
import { Field, FormActions, FormError, inputClasses } from "../../components/forms";
import { useToast } from "../../components/Toast";
import { buttonClasses } from "../../components/ui";
import { friendlyError, must, supabase } from "../../lib/supabase";
import { amazonCode, amazonSearchUrl, findLink, isAmazonLink, isAmazonShareLink } from "../../lib/weeklyOrder";
import { resolveProductLink } from "./buyLink";
import type { WeeklyItem } from "./shared";

/** Says, while typing, whether the link is good enough for the Amazon cart button. */
export function AmazonLinkHint({ url }: { url: string }) {
  const link = findLink(url) ?? url.trim();
  if (!link) return <>In the Amazon app: open the product, tap Share, then Copy link.</>;
  if (amazonCode(link)) return <span className="text-ok">Product link. It can go straight into the Amazon cart.</span>;
  if (isAmazonShareLink(link)) return <>Short Amazon link. The product is looked up when you save.</>;
  if (isAmazonLink(link)) return <>This is a search, not one product. To use the cart button, paste the product's own link.</>;
  return null;
}

/** Opens a page in a new tab, so the order stays where it was. */
export function OutLink(props: { href: string; children: string; className?: string }) {
  return (
    <a href={props.href} target="_blank" rel="noopener noreferrer" className={props.className}>
      {props.children}
      <ExternalLink aria-hidden className="size-3.5" />
    </a>
  );
}

/** One-time step for an item whose link doesn't say which product it is. */
export function PasteLinkDialog({ item, onClose }: { item: WeeklyItem | null; onClose: () => void }) {
  return (
    <Dialog open={item !== null} onClose={onClose} title="Add its Amazon link" description={item?.name}>
      {item && <PasteLinkForm key={item.id} item={item} onClose={onClose} />}
    </Dialog>
  );
}

function PasteLinkForm({ item, onClose }: { item: WeeklyItem; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  // A short link from before can be looked up as it is.
  const [url, setUrl] = useState(isAmazonShareLink(item.purchaseUrl) ? item.purchaseUrl! : "");
  const save = useMutation({
    mutationFn: async () => {
      const purchase_url = await resolveProductLink(url);
      must(await supabase!.from("items").update({ purchase_url }).eq("id", item.id));
    },
    onSuccess: async () => {
      await Promise.all(["items", "item", "item-edit"].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
      toast("Link saved. You won't need to do this again for this item.");
      onClose();
    },
  });

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        save.mutate();
      }}
      className="flex flex-col gap-4"
      noValidate
    >
      <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-ink-muted marker:font-medium marker:text-ink">
        <li>Find it on Amazon and open the exact one you buy.</li>
        <li>Tap Share, then Copy link. On a computer, copy the address at the top.</li>
        <li>Come back here and paste it.</li>
      </ol>
      <OutLink
        href={isAmazonLink(item.purchaseUrl) ? item.purchaseUrl! : amazonSearchUrl(item.name)}
        className={buttonClasses("secondary", "md", "self-start")}
      >
        Find it on Amazon
      </OutLink>
      <Field label="Product link" htmlFor="paste-link" hint={<AmazonLinkHint url={url} />}>
        <input
          id="paste-link"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          inputMode="url"
          autoCapitalize="none"
          autoComplete="off"
          placeholder="Paste here"
          className={inputClasses}
        />
      </Field>
      <FormError message={save.error ? friendlyError(save.error) : null} />
      <FormActions onCancel={onClose} submitLabel="Save link" busyLabel="Checking…" busy={save.isPending} disabled={!url.trim()} />
    </form>
  );
}

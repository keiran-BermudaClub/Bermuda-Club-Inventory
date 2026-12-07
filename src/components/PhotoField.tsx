import { useEffect, useId, useRef, useState } from "react";
import { Camera, Trash2 } from "lucide-react";
import { buttonClasses } from "./ui";
import { ItemPhoto } from "./ItemPhoto";

/**
 * Pick or take a photo. On a phone, the button offers the camera or the photo
 * library. Nothing is uploaded until the form is saved.
 */
export function PhotoField(props: {
  /** The photo already saved on the item, if any. */
  savedPath: string | null;
  /** A new photo chosen but not yet saved. */
  file: File | null;
  /** True when the saved photo should be removed on save. */
  removed: boolean;
  icon?: string | null;
  onPick: (file: File) => void;
  onRemove: () => void;
}) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!props.file) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(props.file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [props.file]);

  const hasPhoto = Boolean(props.file) || (Boolean(props.savedPath) && !props.removed);

  return (
    <div className="flex items-center gap-4">
      {previewUrl ? (
        <img src={previewUrl} alt="New photo" className="size-28 shrink-0 rounded-2xl object-cover sm:size-32" />
      ) : (
        <ItemPhoto
          path={props.removed ? null : props.savedPath}
          icon={props.icon}
          size="full"
          alt="Current photo"
          className="size-28 rounded-2xl sm:size-32"
        />
      )}
      <div className="flex min-w-0 flex-col items-start gap-2">
        <label htmlFor={inputId} className={buttonClasses("secondary", "md", "cursor-pointer")}>
          <Camera aria-hidden className="size-4" />
          {hasPhoto ? "Change photo" : "Add a photo"}
        </label>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) props.onPick(file);
            e.target.value = ""; // allow choosing the same file again
          }}
        />
        {hasPhoto ? (
          <button
            type="button"
            onClick={props.onRemove}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-ink-muted hover:bg-sand-deep hover:text-ink"
          >
            <Trash2 aria-hidden className="size-3.5" />
            Remove photo
          </button>
        ) : (
          <p className="text-sm text-ink-muted">A photo helps people recognise it on the shelf.</p>
        )}
      </div>
    </div>
  );
}

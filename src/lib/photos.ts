import { supabase } from "./supabase";

/**
 * Item and location photos.
 *
 * Phone photos are often 3–8 MB. Before uploading, each one is shrunk on the
 * device into two small files:
 *   full  — up to 1600 px on the long side (about 150–300 KB), for the item page
 *   thumb — 320 px (about 15 KB), for lists
 * That keeps the free 1 GB of storage good for thousands of photos and makes
 * lists load quickly on club Wi-Fi.
 *
 * File names are random, so a new photo never overwrites an old one and the
 * browser can cache each file for a year.
 */

export const PHOTO_BUCKET = "photos";

const FULL_SIZE = 1600;
const THUMB_SIZE = 320;

type Encoded = { blob: Blob; ext: "webp" | "jpg" };

/** "items/abc.webp" → "items/abc-thumb.webp" */
export function thumbPath(path: string): string {
  return path.replace(/(\.[a-z0-9]+)$/i, "-thumb$1");
}

/** Public address of a stored photo (or its small version). */
export function photoUrl(path: string | null | undefined, size: "full" | "thumb" = "full"): string | null {
  if (!path || !supabase) return null;
  return supabase.storage.from(PHOTO_BUCKET).getPublicUrl(size === "thumb" ? thumbPath(path) : path).data.publicUrl;
}

async function decode(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("This photo couldn't be opened. Try a JPG or PNG, or take the photo again.");
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Draws the image no larger than maxSize, then saves as WebP (or JPEG where WebP isn't supported, e.g. older iPhones). */
async function encode(image: ImageBitmap, maxSize: number, quality: number): Promise<Encoded> {
  const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This device couldn't prepare the photo.");
  ctx.fillStyle = "#ffffff"; // transparent PNGs get a white background, not black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

  const webp = await toBlob(canvas, "image/webp", quality);
  if (webp && webp.type === "image/webp") return { blob: webp, ext: "webp" };
  const jpeg = await toBlob(canvas, "image/jpeg", quality);
  if (jpeg) return { blob: jpeg, ext: "jpg" };
  throw new Error("This device couldn't prepare the photo.");
}

/** Shrinks a photo and uploads both sizes. Returns the stored path to save on the item. */
export async function uploadPhoto(file: File, folder: "items" | "locations"): Promise<string> {
  if (!supabase) throw new Error("Not connected to the database.");
  if (!file.type.startsWith("image/") && file.type !== "") {
    throw new Error("That file isn't a photo.");
  }

  const image = await decode(file);
  let full: Encoded;
  let thumb: Encoded;
  try {
    full = await encode(image, FULL_SIZE, 0.82);
    thumb = await encode(image, THUMB_SIZE, 0.78);
  } finally {
    image.close();
  }

  const path = `${folder}/${crypto.randomUUID()}.${full.ext}`;
  const options = (enc: Encoded) => ({
    contentType: enc.ext === "webp" ? "image/webp" : "image/jpeg",
    cacheControl: "31536000",
    upsert: false,
  });

  const main = await supabase.storage.from(PHOTO_BUCKET).upload(path, full.blob, options(full));
  if (main.error) throw main.error;
  const small = await supabase.storage.from(PHOTO_BUCKET).upload(thumbPath(path), thumb.blob, options(thumb));
  if (small.error) {
    await deletePhoto(path);
    throw small.error;
  }
  return path;
}

/** Removes a photo and its small version. Never throws: a leftover file is harmless. */
export async function deletePhoto(path: string | null | undefined): Promise<void> {
  if (!path || !supabase) return;
  try {
    await supabase.storage.from(PHOTO_BUCKET).remove([path, thumbPath(path)]);
  } catch {
    // Ignore: the item no longer points at it either way.
  }
}

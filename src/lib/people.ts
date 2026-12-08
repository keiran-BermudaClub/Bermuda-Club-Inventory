import { FunctionsFetchError, FunctionsHttpError } from "@supabase/supabase-js";
import type { AppRole } from "./auth";
import type { Database } from "./database.types";
import { supabase } from "./supabase";

/** One row of the People page (from the list_people database function). */
export type Person = Database["public"]["Functions"]["list_people"]["Returns"][number];

/** The shortest password the app accepts. */
export const PASSWORD_MIN = 8;

type PeopleRequest =
  | { action: "create"; email: string; fullName: string; role: AppRole; siteIds: string[]; password: string }
  | { action: "reset-password"; userId: string; password: string }
  | { action: "set-active"; userId: string; active: boolean }
  | { action: "remove"; userId: string };

/**
 * Runs one action in the "people" server function (supabase/functions/people),
 * which holds the server key needed to add accounts and set passwords.
 * Throws an Error with a plain-English message when it doesn't work.
 */
export async function callPeople(request: PeopleRequest): Promise<{ ok: true; id?: string }> {
  if (!supabase) throw new Error("The app isn't connected to the database yet.");
  const { data, error } = await supabase.functions.invoke("people", { body: request });
  if (!error) return data;

  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response;
    const body = await response.json().catch(() => null);
    if (body && typeof body.error === "string") throw new Error(body.error);
    if (response.status === 401) throw new Error("Please sign out, sign in again, and try once more.");
    if (response.status === 404) throw new Error("The account service isn't available yet. Try again in a few minutes.");
    throw new Error(`The account service had a problem (${response.status}). Please try again.`);
  }
  // No answer at all: friendlyError() turns this into the "check your connection" message.
  if (error instanceof FunctionsFetchError) throw new Error("Failed to fetch");
  throw error;
}

// Short, friendly words that are easy to read out or text to someone.
const WORDS = [
  "coral", "palm", "lagoon", "harbor", "island", "breeze", "sunset", "pebble",
  "shell", "reef", "tide", "wave", "dune", "cove", "pier", "sail",
  "anchor", "compass", "lantern", "cedar", "willow", "birch", "olive", "lemon",
  "mango", "papaya", "cherry", "peach", "plum", "melon", "ginger", "basil",
  "mint", "sage", "thyme", "honey", "cocoa", "toffee", "maple", "acorn",
  "meadow", "garden", "orchid", "lotus", "tulip", "daisy", "iris", "violet",
  "hibiscus", "fern", "moss", "clover", "river", "brook", "canyon", "summit",
  "valley", "forest", "prairie", "glacier", "comet", "planet", "orbit", "rocket",
  "falcon", "heron", "pelican", "dolphin", "turtle", "marlin", "otter", "panda",
  "koala", "tiger", "zebra", "bison", "robin", "sparrow", "parrot", "finch",
  "eagle", "swan", "golf", "fairway", "putter", "birdie", "caddie", "tennis",
  "racket", "yoga", "spa", "sauna", "cabana", "towel", "candle", "velvet",
  "silver", "copper", "amber", "ivory", "jade", "pearl", "ruby", "topaz",
  "opal", "indigo", "scarlet", "crimson", "saffron", "cobalt", "azure", "marble",
  "granite", "beacon", "voyage", "journey", "ribbon", "button", "pillow", "blanket",
  "teapot", "biscuit", "muffin", "pretzel", "waffle", "pancake", "sorbet", "gelato",
];

/**
 * A random temporary password that's easy to pass on, like "Coral-Pelican-Sorbet-47".
 * It's only used once: the person chooses their own when they first sign in.
 */
export function temporaryPassword(): string {
  const random = new Uint32Array(4);
  crypto.getRandomValues(random);
  const word = (n: number) => {
    const w = WORDS[n % WORDS.length];
    return w[0].toUpperCase() + w.slice(1);
  };
  return `${word(random[0])}-${word(random[1])}-${word(random[2])}-${10 + (random[3] % 90)}`;
}

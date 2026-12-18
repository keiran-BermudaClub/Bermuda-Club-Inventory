/*
 * Putting the app on a phone's home screen.
 *
 * iPhones and iPads only do this from the Share menu, so they get written
 * steps. Android (Chrome, Edge, Samsung Internet) can offer its own
 * "Install" pop-up, which the app keeps hold of so a button can open it.
 */
import { useSyncExternalStore } from "react";

/** Chrome's install pop-up. Not in TypeScript's built-in types yet. */
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export type Platform = "ios" | "android" | "desktop";

/** iPads report themselves as Macs, so a Mac with a touch screen is an iPad. */
export function platformOf(userAgent: string, touchPoints: number): Platform {
  if (/iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && touchPoints > 1)) return "ios";
  if (/Android/i.test(userAgent)) return "android";
  return "desktop";
}

export const platform: Platform =
  typeof navigator === "undefined" ? "desktop" : platformOf(navigator.userAgent, navigator.maxTouchPoints ?? 0);

/** Opened from the home screen icon rather than in a browser tab. */
export function isInstalled(): boolean {
  if (typeof window === "undefined") return false;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || window.matchMedia("(display-mode: standalone)").matches;
}

let promptEvent: InstallPromptEvent | null = null;
let installedNow = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/**
 * Listens for Android's install pop-up from the very start, because it can be
 * offered before any screen is showing. Called once, in main.tsx.
 */
export function listenForInstall() {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // shown from our own button instead
    promptEvent = e as InstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    promptEvent = null;
    installedNow = true;
    notify();
  });
}

type InstallState = { installed: boolean; canPrompt: boolean };
let snapshot: InstallState = { installed: false, canPrompt: false };

function read(): InstallState {
  const installed = installedNow || isInstalled();
  const canPrompt = promptEvent !== null;
  if (snapshot.installed !== installed || snapshot.canPrompt !== canPrompt) snapshot = { installed, canPrompt };
  return snapshot;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Whether the app is on the home screen already, and whether the phone can install it with one tap. */
export function useInstall() {
  const state = useSyncExternalStore(subscribe, read, read);
  return {
    ...state,
    /** Opens the phone's own "Install app?" pop-up. True if the person said yes. */
    async prompt(): Promise<boolean> {
      const event = promptEvent;
      if (!event) return false;
      promptEvent = null; // it can only be used once
      notify();
      await event.prompt();
      const { outcome } = await event.userChoice;
      return outcome === "accepted";
    },
  };
}

/** "Not now" on the home screen card is remembered on this device. */
const HINT_KEY = "install-hint-dismissed";

export function hintDismissed(): boolean {
  try {
    return localStorage.getItem(HINT_KEY) !== null;
  } catch {
    return false;
  }
}

export function dismissHint() {
  try {
    localStorage.setItem(HINT_KEY, new Date().toISOString());
  } catch {
    // Private browsing: the card just comes back next time.
  }
}

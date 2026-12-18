import { useState, type ReactNode } from "react";
import { CircleCheck, Download, EllipsisVertical, Share, Smartphone, SquarePlus } from "lucide-react";
import { Dialog } from "./Dialog";
import { useToast } from "./Toast";
import { buttonClasses } from "./ui";
import { dismissHint, hintDismissed, platform, useInstall, type Platform } from "../lib/install";

/** A small picture of the button to look for, inline in the text. */
function Key({ children }: { children: ReactNode }) {
  return (
    <span className="mx-0.5 inline-flex translate-y-0.5 items-center justify-center rounded-md border border-line bg-sand px-1 py-0.5 text-ink">
      {children}
    </span>
  );
}

function Steps({ title, steps }: { title?: string; steps: ReactNode[] }) {
  return (
    <div>
      {title && <h3 className="mb-2 font-medium text-ink">{title}</h3>}
      <ol className="flex flex-col gap-3">
        {steps.map((step, i) => (
          <li key={i} className="flex gap-3 text-sm leading-relaxed text-ink">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-lagoon-tint text-xs font-semibold text-lagoon">
              {i + 1}
            </span>
            <span className="min-w-0 flex-1 pt-0.5">{step}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

const IPHONE_STEPS: ReactNode[] = [
  <>
    Open this page in <strong>Safari</strong> and tap the Share button{" "}
    <Key>
      <Share aria-label="Share" className="size-3.5" />
    </Key>
    . On newer iPhones it's inside the <strong>•••</strong> button at the bottom.
  </>,
  <>
    Scroll down and tap <strong>Add to Home Screen</strong>{" "}
    <Key>
      <SquarePlus aria-hidden className="size-3.5" />
    </Key>
    .
  </>,
  <>
    Tap <strong>Add</strong>. Open the app from the new Bermuda icon and sign in once more (iPhones keep it separate from Safari).
    After that you stay signed in.
  </>,
];

const ANDROID_STEPS: ReactNode[] = [
  <>
    In <strong>Chrome</strong>, tap the menu button{" "}
    <Key>
      <EllipsisVertical aria-label="Menu" className="size-3.5" />
    </Key>{" "}
    at the top right.
  </>,
  <>
    Tap <strong>Add to Home screen</strong> (some phones say <strong>Install app</strong>).
  </>,
  <>
    Tap <strong>Install</strong>. The Bermuda icon appears on your home screen. Open the app from there from now on.
  </>,
];

/** Step-by-step help for this phone, or for both kinds of phone on a computer. */
export function InstallSteps({ on = platform }: { on?: Platform }) {
  if (on === "ios") return <Steps steps={IPHONE_STEPS} />;
  if (on === "android") return <Steps steps={ANDROID_STEPS} />;
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-ink-muted">Do this on your phone or iPad, after signing in there.</p>
      <Steps title="iPhone or iPad" steps={IPHONE_STEPS} />
      <Steps title="Android" steps={ANDROID_STEPS} />
    </div>
  );
}

/** For Your account: always there, so the steps are easy to find again. */
export function InstallSection() {
  const install = useInstall();
  const toast = useToast();
  if (install.installed) {
    return (
      <p className="flex items-center gap-2 text-sm text-ok">
        <CircleCheck aria-hidden className="size-4 shrink-0" />
        You're using the app from your home screen.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm leading-relaxed text-ink-muted">
        Add the app to your home screen and it opens like any other app: full screen, with the Bermuda icon, and you stay signed in.
      </p>
      {install.canPrompt && (
        <button
          type="button"
          onClick={async () => {
            if (await install.prompt()) toast("Added to your home screen.");
          }}
          className={buttonClasses("primary", "md", "self-start")}
        >
          <Download aria-hidden className="size-4" />
          Install the app
        </button>
      )}
      <InstallSteps />
    </div>
  );
}

/** On the home screen, for phones and iPads that haven't added the app yet. Goes away for good with "Not now". */
export function InstallCard() {
  const install = useInstall();
  const toast = useToast();
  const [hidden, setHidden] = useState(hintDismissed);
  const [showing, setShowing] = useState(false);
  if (install.installed || hidden || platform === "desktop") return null;

  return (
    <section aria-label="Put the app on your home screen" className="mt-6 max-w-2xl rounded-2xl border border-bermuda-pink/40 bg-blush/60 p-4 sm:p-5">
      <div className="flex gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white text-pink-deep">
          <Smartphone aria-hidden className="size-5" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-medium text-ink">Put the app on your home screen</h2>
          <p className="mt-0.5 text-sm leading-snug text-ink-muted">One tap to open it next time, full screen, with the Bermuda icon.</p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {install.canPrompt ? (
          <button
            type="button"
            onClick={async () => {
              if (await install.prompt()) toast("Added to your home screen.");
            }}
            className={buttonClasses("primary", "md")}
          >
            <Download aria-hidden className="size-4" />
            Install
          </button>
        ) : (
          <button type="button" onClick={() => setShowing(true)} className={buttonClasses("primary", "md")}>
            Show me how
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            dismissHint();
            setHidden(true);
            toast("You'll find the steps under Your account.");
          }}
          className={buttonClasses("quiet", "md")}
        >
          Not now
        </button>
      </div>

      <Dialog
        open={showing}
        onClose={() => setShowing(false)}
        title="Add to your home screen"
        description={platform === "ios" ? "Three taps in Safari." : "Three taps in Chrome."}
      >
        <InstallSteps />
        <button type="button" onClick={() => setShowing(false)} className={buttonClasses("secondary", "lg", "mt-6 w-full")}>
          Done
        </button>
      </Dialog>
    </section>
  );
}

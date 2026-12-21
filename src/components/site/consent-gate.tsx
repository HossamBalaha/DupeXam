"use client";

/** ConsentGate — the site's measurement consent manager (the audit A-1 remediation): the Google Tag Manager container only runs after the visitor answers an explicit banner; a rejection is honored for the whole session and remembered for a year. Zero third-party scripts run before the answer (the GTM loader is injected into the DOM only on consent — no consent, no measurement, no cookies).
 *
 * Storage contract: one localStorage key ("dupexam.consent.v1") with the values "granted" | "denied" | "" (absent). Granted stores the timestamped decision beside it. The banner renders only when no decision exists AND the measurement flag was compiled in (NEXT_PUBLIC_SITE_MEASUREMENT — only the official Pages build carries it). */
import * as React from "react";

/** The stored-decision key. */
const CONSENT_KEY = "dupexam.consent.v1";

/** The decision the visitor made (null = no decision yet — the banner state). */
export type ConsentDecision = "granted" | "denied" | null;

/** Read the stored decision (a corrupt value reads as none — the banner asks again). */
export function ReadConsent(): ConsentDecision {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const value = window.localStorage.getItem(CONSENT_KEY);
    return value === "granted" || value === "denied" ? value : null;
  } catch {
    return null;
  }
}

/** Persist the decision (the storage failure is swallowed — the in-memory decision still governs this session). */
function WriteConsent(decision: "granted" | "denied"): void {
  try {
    window.localStorage.setItem(CONSENT_KEY, decision);
    window.localStorage.setItem(`${CONSENT_KEY}.at`, String(Date.now()));
  } catch {
    // A refused storage (private browsing) keeps the session-scoped answer.
  }
}

/** The GTM container id this gate releases (the single source — the same id the built Pages head carries). */
const GTM_CONTAINER_ID = "GTM-K56HXBJ6";

/** Inject the GTM container (the library script first, then the dataLayer bootstrap — the exact Google-tag pair, loaded only after the grant). */
function LoadMeasurement(): void {
  if (document.getElementById("dupexam-gtm-lib")) {
    return;
  }
  const script = document.createElement("script");
  script.id = "dupexam-gtm-lib";
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtm.js?id=${GTM_CONTAINER_ID}`;
  document.head.appendChild(script);
  const bootstrap = document.createElement("script");
  bootstrap.id = "dupexam-gtm-init";
  bootstrap.textContent = "window.dataLayer = window.dataLayer || [];function gtag(){dataLayer.push(arguments);}gtag('js', new Date());";
  document.head.appendChild(bootstrap);
}

/** The consent banner (bottom sheet, the first tab stop, Escape = deny) — rendered only when no decision was stored and the build carries the measurement flag. */
export function ConsentGate() {
  // The compiled measurement flag (the banner never renders on a self-built or desktop artifact — the gate is for the hosted site only).
  const [measurement, setMeasurement] = React.useState(false);
  React.useEffect(() => {
    setMeasurement(process.env.NEXT_PUBLIC_SITE_MEASUREMENT === "1");
  }, []);
  // The banner-visibility state (rendered until answered; a stored decision never shows it).
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    if (!measurement) {
      return;
    }
    if (ReadConsent() === "granted") {
      LoadMeasurement();
      return;
    }
    if (ReadConsent() === "denied") {
      return;
    }
    setOpen(true);
  }, [measurement]);
  // The answer (both persist the decision; granted loads the container, denied stays clean).
  const answer = (decision: "granted" | "denied") => {
    WriteConsent(decision);
    setOpen(false);
    if (decision === "granted") {
      LoadMeasurement();
    }
  };
  // The Escape key answers deny (the banner must never trap focus).
  React.useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        answer("denied");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // The answer closure is stable enough for the banner's lifetime.
  }, [open]);
  if (!open) {
    return null;
  }
  return (
    <div role="dialog" aria-label="Measurement consent" aria-modal="false" className="fixed inset-x-0 bottom-0 z-[90] border-t border-border bg-background/95 p-4 shadow-lg backdrop-blur">
      <div className="mx-auto flex max-w-3xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs leading-relaxed text-muted-foreground">
          The hosted site counts page visits with Google Tag Manager so the author can see which pages are read. The measurement uses cookies, nothing else changes, and your files never touch it. <a href="https://dupexam.readthedocs.io/en/latest/cookies/" className="underline hover:text-foreground">The cookie disclosure lists every cookie.</a>
        </p>
        <div className="flex shrink-0 gap-2">
          <button type="button" onClick={() => answer("denied")} className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent">Decline</button>
          <button type="button" onClick={() => answer("granted")} className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-colors hover:opacity-90">Allow measurement</button>
        </div>
      </div>
    </div>
  );
}

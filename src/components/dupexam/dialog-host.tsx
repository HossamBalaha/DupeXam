"use client";

/** The shared modal primitives (the IDE parity): every prompt / confirm / alert in the IDE routes through these themed dialogs instead of the browser's native window.prompt / window.confirm / window.alert — the native ones freeze the whole app, ignore the theme, and cannot be styled. */
import * as React from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** The modal request kinds. */
type ModalKind = "prompt" | "confirm" | "alert";

/** One pending modal request. */
interface ModalRequest {
  /** The request kind. */
  kind: ModalKind;
  /** The dialog title. */
  title: string;
  /** The body message. */
  message: string;
  /** The input pre-fill (prompt only). */
  defaultValue?: string;
  /** The input placeholder (prompt only). */
  placeholder?: string;
  /** The input validation pattern (prompt only). */
  pattern?: string;
  /** True when the confirm button renders destructive. */
  destructive?: boolean;
  /** The confirm button label. */
  confirmLabel?: string;
  /** The cancel button label. */
  cancelLabel?: string;
  /** True when a monospace body fits better (hashes, paths, log output). */
  monospace?: boolean;
}

/** The provider-held state. */
interface ModalHostApi {
  /** Open a prompt; resolves with the entered string or null when cancelled. */
  Prompt(title: string, message: string, options?: { defaultValue?: string; placeholder?: string; pattern?: string; confirmLabel?: string }): Promise<string | null>;
  /** Open a confirm; resolves true/false. */
  Confirm(title: string, message: string, options?: { destructive?: boolean; confirmLabel?: string; cancelLabel?: string }): Promise<boolean>;
  /** Open an alert; resolves when dismissed. */
  Alert(title: string, message: string, options?: { monospace?: boolean }): Promise<void>;
}

/** The host api shape (exported for the ide-state re-export). */
export type { ModalHostApi };

/** The host context (the call sites use the hook, not the internals). */
const ModalHostContext = React.createContext<ModalHostApi | null>(null);

/** The imperative bridge: the mounted host registers its api here so non-hook consumers (the ide-state actions map) can prompt/confirm without the hook's provider-position constraint. */
const bridge: { Api: ModalHostApi | null } = { Api: null };

/** The provider + host component (mount once near the shell root). */
export function ModalHost({ children }: { children: React.ReactNode }) {
  // The pending request and the resolve bridge.
  const [request, setRequest] = React.useState<ModalRequest | null>(null);
  const resolver = React.useRef<((value: string | boolean | null) => void) | null>(null);
  // The current request's kind (the DISPLACED request settles with ITS OWN cancel value — reading the incoming request's kind settled a pending Prompt with boolean false instead of null, violating the Promise<string|null> contract).
  const kindRef = React.useRef<ModalKind | null>(null);
  // The document-root gate (the app-level chords read data-modal-open — a destructive Confirm opened from the log panel must gate Ctrl+A/Ctrl+Z exactly like the settings dialog does, not sit invisible to the shell's overlay gate).
  React.useEffect(() => {
    if (request !== null) {
      document.documentElement.dataset.modalOpen = "1";
    } else {
      delete document.documentElement.dataset.modalOpen;
    }
  }, [request]);
  // The unmount settle: every pending call resolves (null/false) instead of leaking never-resolving promises.
  React.useEffect(() => {
    const pendingResolver = resolver;
    bridge.Api = api.current;
    return () => {
      bridge.Api = null;
      pendingResolver.current?.(null);
      pendingResolver.current = null;
      delete document.documentElement.dataset.modalOpen;
    };
  }, []);
  // The prompt input draft.
  const [draft, setDraft] = React.useState("");
  // The validation verdict (pattern + non-empty).
  const [invalid, setInvalid] = React.useState(false);
  // The open request lifecycle: open sets the draft and the validation state. A SECOND request
  // while one is open settles the FIRST immediately (false/null — the old overwrite leaked a
  // never-resolving promise on the caller's side).
  const open = (next: ModalRequest, resolve: (value: string | boolean | null) => void) => {
    if (resolver.current) {
      // The displaced request settles with ITS OWN cancel value (never the incoming one's).
      const displacedKind = kindRef.current;
      resolver.current(displacedKind === "alert" ? true : displacedKind === "prompt" ? null : false);
      resolver.current = null;
    }
    setRequest(next);
    setDraft(next.defaultValue ?? "");
    setInvalid(false);
    kindRef.current = next.kind;
    resolver.current = resolve;
  };
  // The close lifecycle: resolve then clear.
  const close = (value: string | boolean | null) => {
    resolver.current?.(value);
    resolver.current = null;
    kindRef.current = null;
    setRequest(null);
  };
  // The api object (stable shape; re-bound each render like the ide actions).
  const api = React.useRef<ModalHostApi>({} as ModalHostApi);
  api.current = {
    Prompt(title, message, options) {
      // The prompt promise.
      return new Promise<string | null>((resolve) => {
        open({ kind: "prompt", title, message, defaultValue: options?.defaultValue, placeholder: options?.placeholder, pattern: options?.pattern, confirmLabel: options?.confirmLabel }, (value) => resolve((value as string | null) ?? null));
      });
    },
    Confirm(title, message, options) {
      // The confirm promise.
      return new Promise<boolean>((resolve) => {
        open({ kind: "confirm", title, message, destructive: options?.destructive, confirmLabel: options?.confirmLabel, cancelLabel: options?.cancelLabel }, (value) => resolve(Boolean(value)));
      });
    },
    Alert(title, message, options) {
      // The alert promise.
      return new Promise<void>((resolve) => {
        open({ kind: "alert", title, message, monospace: options?.monospace }, () => resolve());
      });
    },
  };
  // The submit validation (Enter key + button share the path).
  const submit = () => {
    const current = request;
    if (!current) {
      return;
    }
    if (current.kind === "prompt") {
      // The empty + pattern guards.
      const empty = !draft.trim();
      const matches = current.pattern ? new RegExp(current.pattern).test(draft) : true;
      if (empty || !matches) {
        setInvalid(true);
        return;
      }
      close(draft);
      return;
    }
    close(true);
  };
  return (
    <ModalHostContext.Provider value={api.current}>
      {children}
      {/* The one dialog surface. */}
      <Dialog open={request !== null} onOpenChange={(openState) => !openState && request && close(request.kind === "alert" ? true : request.kind === "prompt" ? null : false)}>
        <DialogContent className="max-w-md" onKeyDown={(event) => {
          // The Enter submit + Escape cancel. Enter NEVER hijacks a focused BUTTON (the old path swallowed the Cancel button's own Enter activation and confirmed the destructive action instead).
          if (event.key === "Enter") {
            const target = event.target as HTMLElement;
            if (target.closest("button")) {
              return;
            }
            event.preventDefault();
            submit();
          }
        }}>
          <DialogHeader>
            <DialogTitle className={request?.destructive ? "text-[var(--danger)]" : undefined}>{request?.title}</DialogTitle>
            <DialogDescription className={request?.monospace ? "font-mono text-xs" : undefined}>{request?.message}</DialogDescription>
          </DialogHeader>
          {/* The prompt input. */}
          {request?.kind === "prompt" && (
            <div className="space-y-1">
              <Input value={draft} autoFocus onChange={(event) => {
                setDraft(event.target.value);
                setInvalid(false);
              }} placeholder={request.placeholder} aria-invalid={invalid} className={invalid ? "border-[var(--danger)]" : undefined} onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  // The stopPropagation keeps the bubbled DialogContent Enter handler from running submit() a SECOND time (the input's own handler already submitted).
                  event.stopPropagation();
                  submit();
                }
              }} />
              {invalid && (
                <p className="text-xs text-[var(--danger)]" role="alert" aria-live="assertive">
                  {request.pattern && !new RegExp(request.pattern).test(draft) ? `The value does not match the required pattern (${request.placeholder ? `e.g. ${request.placeholder}` : "see the hint"}).` : draft.trim() ? "The value does not match the required pattern." : "The value cannot be empty."}
                </p>
 )}
            </div>
 )}
          <DialogFooter>
            {request?.kind !== "alert" && (
              <Button variant="outline" onClick={() => close(request?.kind === "prompt" ? null : false)}>
                {request?.cancelLabel ?? "Cancel"}
              </Button>
 )}
            <Button variant={request?.destructive ? "destructive" : "default"} onClick={submit}>
              {request?.confirmLabel ?? (request?.kind === "prompt" ? "OK" : request?.kind === "confirm" ? "Confirm" : "Close")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </ModalHostContext.Provider>
 );
}

/** The consumer hook (throws outside the provider). */
export function useModals(): ModalHostApi {
  // The context read.
  const context = React.useContext(ModalHostContext);
  if (!context) {
    throw new Error("useModals must be used inside ModalHost");
  }
  return context;
}

/** The imperative accessor (for non-hook consumers — the ide-state actions map): the mounted host's api, or a no-op fallback that resolves null/false BEFORE the host mounts (boot-time calls cannot hang). */
export function GetModalApi(): ModalHostApi {
  // The bridge read with the safe fallback.
  if (bridge.Api) {
    return bridge.Api;
  }
  return {
    Prompt: () => Promise.resolve(null),
    Confirm: () => Promise.resolve(false),
    Alert: () => Promise.resolve(undefined),
  };
}

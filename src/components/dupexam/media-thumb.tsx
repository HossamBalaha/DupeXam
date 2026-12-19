"use client";

/** The shared media-thumbnail core — the ONE preview contract both boards render: the results gallery's tiles and the Smart Organizer's cluster preview (the list rows' inline chips, the gallery view's tiles and the preview drawer's poster). It mirrors the results tab's tile phases exactly — an image resolves through createImageBitmap (the decode runs off the main thread, a 192×192 cover-cropped JPEG), a video through the first-frame capture, everything else renders its typed glyph without fetching a byte, and every phase (idle → loading → ready → failed) has its own honest visual. The resolution is LAZY through an IntersectionObserver (the results gallery's own contract): opening a 400-file cluster only resolves the tiles near the viewport instead of firing 400 simultaneous decodes (the exact memory-pressure suspect the sampling field report named) — a missing observer (or an eager call site) resolves immediately. */

import * as React from "react";
import { Loader2 } from "lucide-react";
import { TileKindFor, CaptureVideoFirstFrame } from "@/components/dupexam/gallery-media";

/** The thumb phases — idle (not visible yet), loading (the spinner), ready (the picture), failed (the typed glyph fallback). */
export type MediaThumbPhase = "idle" | "loading" | "ready" | "failed";

/** The lazy media resolver — one hook for every preview surface. Give it the file object and the extension; it reports the thumbnail URL and the phase. A typed-glyph kind (audio, archive, code, document…) never reads a byte; an image decodes off-thread; a video captures its first frame — but ONLY once the wrapper scrolls near the viewport (the results gallery's IntersectionObserver contract). The eager flag force-resolves (a drawer's poster, an always-visible chip); the wrapper ref rides the returned object so the caller attaches it to its own DOM. The URL is owned by the hook and revoked on change/unmount. */
export function useMediaThumb(file: File | null | undefined, ext: string, eager = false): { Kind: ReturnType<typeof TileKindFor>; Phase: MediaThumbPhase; Url: string | null; WrapperRef: React.RefObject<HTMLDivElement | null> } {
  // The typed kind for the extension (image / video / glyph).
  const kind = React.useMemo(() => TileKindFor(ext), [ext]);
  // The resolved thumbnail URL (null until the tile resolves).
  const [url, setUrl] = React.useState<string | null>(null);
  // The load phase.
  const [phase, setPhase] = React.useState<MediaThumbPhase>("idle");
  // The wrapper ref the CALLER attaches to its tile container (the observer reads the element's intersection).
  const wrapperRef = React.useRef<HTMLDivElement | null>(null);
  // The visibility gate — flipped by the observer; eager mode or a missing observer starts resolved.
  const [inView, setInView] = React.useState(eager || typeof IntersectionObserver === "undefined");
  React.useEffect(() => {
    // The eager / resolved short-circuits.
    if (eager || inView || typeof IntersectionObserver === "undefined") {
      return undefined;
    }
    // The element probe (a wrapper with no element yet resolves eagerly — the observer has nothing to watch).
    const element = wrapperRef.current;
    if (!element) {
      setInView(true);
      return undefined;
    }
    // The lazy gate — the same 300 px rootMargin the results gallery's tiles carry (a tile one screen ahead starts resolving so the scroll never waits on a decode).
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setInView(true);
        observer.disconnect();
      }
    }, { rootMargin: "300px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [eager, inView]);
  // The resolution effect (media only; a glyph kind never enters it).
  React.useEffect(() => {
    // A changed file resets any resolved thumbnail — the cleanup revoked the previous URL, and a stale "ready" state must not render the revoked string under the new file (the spinner renders instead).
    setUrl(null);
    setPhase("idle");
    // The media gate: a typed-glyph tile never reads a byte (the old tile fetched EVERY member — a .json fetched its whole body just to render the ".json" label).
    if (!inView || kind.Media === "none") {
      return undefined;
    }
    // The revoke guard.
    let active = true;
    // The created URL holder.
    let objectUrl: string | null = null;
    void (async () => {
      if (!file) {
        return;
      }
      setPhase("loading");
      try {
        // The image path — createImageBitmap decodes on the browser's bitmap pipeline (a worker thread in Chromium), then the bitmap is cover-cropped onto a 192×192 canvas and exported as a small JPEG: the scroll NEVER waits on a multi-megapixel decode. A browser without the API falls back to the plain object URL over an async-decoded <img>.
        if (kind.Media === "image") {
          if (typeof createImageBitmap === "function") {
            const bitmap = await createImageBitmap(file);
            // The cover-crop source rect (a square destination over a possibly non-square picture).
            const side = Math.min(bitmap.width, bitmap.height);
            const sx = (bitmap.width - side) / 2;
            const sy = (bitmap.height - side) / 2;
            const canvas = document.createElement("canvas");
            canvas.width = 192;
            canvas.height = 192;
            const context = canvas.getContext("2d");
            if (!context) {
              bitmap.close?.();
              throw new Error("no 2d context");
            }
            context.drawImage(bitmap, sx, sy, side, side, 0, 0, 192, 192);
            bitmap.close?.();
            const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", 0.85));
            if (!active) {
              return;
            }
            if (blob) {
              objectUrl = URL.createObjectURL(blob);
              setUrl(objectUrl);
              setPhase("ready");
            } else {
              setPhase("failed");
            }
          } else {
            // The no-bitmap-API fallback — the plain object URL over an async-decoded <img>.
            objectUrl = URL.createObjectURL(file);
            setUrl(objectUrl);
            setPhase("ready");
          }
          return;
        }
        // The video path — the first-frame capture (a real poster frame through the media pipeline, off the main thread). A capture that fails — an undecodable codec, a vanished file, a deadline, or a frame that decoded to a uniform slate — falls to the video GLYPH tile (an icon, never a blank or grayish square).
        const captured = await CaptureVideoFirstFrame(file);
        if (!active) {
          // Unmounted mid-capture: the capture minted its own blob URL — revoke it or it leaks (the cleanup below only revokes objectUrl, never assigned here).
          if (captured) {
            URL.revokeObjectURL(captured);
          }
          return;
        }
        if (captured) {
          objectUrl = captured;
          setUrl(captured);
          setPhase("ready");
          return;
        }
        setPhase("failed");
      } catch {
        // The vanished file or the decode refusal: the typed tile renders instead (never a blank square).
        if (active) {
          setPhase("failed");
        }
      }
    })();
    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [inView, kind.Media, file]);
  return { Kind: kind, Phase: phase, Url: url, WrapperRef: wrapperRef };
}

/** The media tile — the shared visual: the picture (image or captured video frame) when ready, the spinner while loading, the typed glyph otherwise (and on failure). Sizing rides the className; the caller owns the click behavior. The lazy flag mirrors the results gallery's tile contract (resolve near the viewport); a drawer poster or an inline chip passes eager. */
export function MediaThumb({ file, ext, name, className = "h-24 w-24", label = true, rounded = "rounded-lg", onOpen, eager = false }: { file: File | null | undefined; ext: string; name: string; className?: string; label?: boolean; rounded?: string; onOpen?: () => void; eager?: boolean }) {
  // The shared resolver.
  const { Kind, Phase, Url, WrapperRef } = useMediaThumb(file, ext, eager);
  // The openable wrapper (the tile click opens the preview drawer when a handler rides along; the results gallery keeps its own select-on-click contract).
  const clickable = onOpen !== undefined;
  return (
    <div
      ref={WrapperRef}
      className={`relative overflow-hidden border border-[var(--border)] ${rounded} ${clickable ? "cursor-pointer hover:border-[var(--primary)]" : ""} ${className}`}
      onClick={clickable ? (event) => { event.stopPropagation(); onOpen(); } : undefined}
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-label={clickable ? `Preview ${name}` : undefined}
      onKeyDown={clickable ? (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onOpen(); } } : undefined}
      title={clickable ? `Preview ${name}` : name}
    >
      {Url && Kind.Media === "image" ? (
        <img src={Url} alt={name} className="h-full w-full object-cover" loading="lazy" decoding="async" />
      ) : Url && Kind.Media === "video" ? (
        /* The captured first frame — a poster picture with the play glyph in the corner. */
        <div className="relative h-full w-full">
          <img src={Url} alt={`${name} — the first frame`} className="h-full w-full object-cover" loading="lazy" decoding="async" />
          <span className="absolute bottom-1 right-1 flex items-center gap-0.5 rounded bg-[color-mix(in_srgb,var(--bg)_65%,transparent)] px-1 py-0.5 text-[8px] font-medium text-[var(--text-muted)]" aria-hidden="true">
            <svg viewBox="0 0 24 24" className="size-2.5" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
            VIDEO
          </span>
        </div>
      ) : Phase === "loading" ? (
        /* The loading phase — the spinner over the muted surface (never a blank or a frozen scroll). */
        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[var(--surface-hover)] text-[var(--text-muted)]" role="status" aria-label={`Loading the ${Kind.Label.toLowerCase()} thumbnail`}>
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          {label ? <span className="font-mono text-[8px] uppercase">loading</span> : null}
        </div>
      ) : (
        /* The typed glyph (or the failed-decode fallback — an icon/symbol, never a blank square). */
        <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-[var(--surface-hover)] text-[var(--text-muted)]" aria-hidden={label ? undefined : "true"}>
          <Kind.Icon className={label ? "size-7" : "size-4"} />
          {label ? <span className="font-mono text-[9px] uppercase">{Kind.Label}</span> : null}
        </div>
      )}
    </div>
  );
}

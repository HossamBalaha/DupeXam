/** The gallery media registry: the extension-kind sets, the typed-glyph picker and the video first-frame capture — the tile contract for the gallery board (images and videos render real thumbnails, everything else renders its glyph without fetching a byte). Extracted from results-view.tsx so the view file stays under the line budget. */
import { Images, FileVideo, FileAudio, FileArchive, FileCode2, FileSpreadsheet, FileType2, File as FileGlyph } from "lucide-react";

/** The gallery tile kind registry: which members render a real thumbnail (image or video) and which render a typed glyph (no byte fetch at all). */
const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".svg", ".heic", ".avif", ".ico", ".tif", ".tiff"]);
const VIDEO_EXTS = new Set([".mp4", ".mov", ".avi", ".mkv", ".webm", ".m4v", ".mpg", ".mpeg", ".wmv", ".flv", ".3gp"]);
const AUDIO_EXTS = new Set([".mp3", ".wav", ".flac", ".m4a", ".ogg", ".aac", ".wma"]);
const ARCHIVE_EXTS = new Set([".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".xz", ".iso"]);
const CODE_EXTS = new Set([".js", ".ts", ".tsx", ".jsx", ".py", ".c", ".cpp", ".h", ".java", ".rs", ".go", ".php", ".rb", ".sh", ".html", ".css", ".json", ".xml", ".yaml", ".yml", ".sql"]);
const SHEET_EXTS = new Set([".xls", ".xlsx", ".csv", ".ods", ".tsv"]);
const DOC_EXTS = new Set([".pdf", ".doc", ".docx", ".txt", ".md", ".odt", ".rtf", ".epub", ".mobi"]);

/** Pick the typed glyph + the human kind label for one extension (the icon tile contract — images and videos render real thumbnails, everything else renders its glyph without fetching a byte). */
export function TileKindFor(ext: string): { Icon: typeof FileGlyph; Label: string; Media: "image" | "video" | "none" } {
  // The image path.
  if (IMAGE_EXTS.has(ext)) {
    return { Icon: Images, Label: "Image", Media: "image" };
  }
  // The video path (the first frame renders as the thumbnail).
  if (VIDEO_EXTS.has(ext)) {
    return { Icon: FileVideo, Label: "Video", Media: "video" };
  }
  // The typed glyph paths (no byte fetch).
  if (AUDIO_EXTS.has(ext)) {
    return { Icon: FileAudio, Label: "Audio", Media: "none" };
  }
  if (ARCHIVE_EXTS.has(ext)) {
    return { Icon: FileArchive, Label: "Archive", Media: "none" };
  }
  if (CODE_EXTS.has(ext)) {
    return { Icon: FileCode2, Label: "Code", Media: "none" };
  }
  if (SHEET_EXTS.has(ext)) {
    return { Icon: FileSpreadsheet, Label: "Sheet", Media: "none" };
  }
  if (DOC_EXTS.has(ext)) {
    return { Icon: FileType2, Label: "Document", Media: "none" };
  }
  return { Icon: FileGlyph, Label: ext ? ext.slice(1).toUpperCase() : "File", Media: "none" };
}

/** Capture one video file's first frame as a JPEG thumbnail — the offscreen video pipeline (metadata preload, a seek to the 0.1s keyframe, a cover-crop draw to a canvas). The whole decode runs in the browser's media pipeline (never the main thread); a 12-second deadline resolves null so a slow codec can never wedge the tile. A frame that decodes to an essentially UNIFORM picture (the black/gray slate many codecs emit before the first keyframe) also resolves null — the caller renders the video glyph tile instead of a blank-looking square. The returned URL is MINTED HERE — the caller owns its revocation (and must revoke it on an unmount abandonment too, not only through its objectUrl slot). */
export async function CaptureVideoFirstFrame(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    // The object URL the offscreen video reads from.
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    // The deadline (a wedged decode must resolve, never hang the tile's loader forever).
    const deadline = window.setTimeout(() => settle(null), 12000);
    let settled = false;
    const settle = (value: string | null) => {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(deadline);
      // The teardown: the element releases its decoder and the object URL goes with it.
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
      resolve(value);
    };
    // The seek stage: once ANY data is loaded (loadeddata first, canplay as the fallback event some
    // codecs emit instead), seek near the start so the drawn frame is a real picture (not a black slate).
    const armSeek = () => {
      try {
        video.currentTime = 0.1;
      } catch {
        // The seek refusal — the current frame draws as-is.
        draw();
      }
    };
    video.addEventListener("loadeddata", armSeek, { once: true });
    video.addEventListener("canplay", armSeek, { once: true });
    // The draw stage: the seeked frame lands on a cover-cropped canvas.
    const draw = () => {
      try {
        const width = video.videoWidth;
        const height = video.videoHeight;
        if (!width || !height) {
          settle(null);
          return;
        }
        // The cover-crop source rect (a square destination over a possibly non-square frame).
        const side = Math.min(width, height);
        const sx = (width - side) / 2;
        const sy = (height - side) / 2;
        const canvas = document.createElement("canvas");
        canvas.width = 192;
        canvas.height = 192;
        const context = canvas.getContext("2d");
        if (!context) {
          settle(null);
          return;
        }
        context.drawImage(video, sx, sy, side, side, 0, 0, 192, 192);
        // The uniform-frame probe: an 8×8 sample grid over the drawn frame — when the luminance range
        // spans less than 8/255 the picture is a flat slate (the pre-keyframe black or the gray an
        // undecodable stream paints), so the capture reports "no usable frame" and the video glyph tile
        // renders instead of a blank-looking square.
        const samples = context.getImageData(0, 0, 192, 192).data;
        let minLuma = 255;
        let maxLuma = 0;
        for (let gy = 0; gy < 8; gy += 1) {
          for (let gx = 0; gx < 8; gx += 1) {
            const offset = ((gy * 24 + 12) * 192 + gx * 24 + 12) * 4;
            const luma = 0.299 * samples[offset] + 0.587 * samples[offset + 1] + 0.114 * samples[offset + 2];
            if (luma < minLuma) {
              minLuma = luma;
            }
            if (luma > maxLuma) {
              maxLuma = luma;
            }
          }
        }
        if (maxLuma - minLuma < 8) {
          settle(null);
          return;
        }
        canvas.toBlob((blob) => {
          settle(blob ? URL.createObjectURL(blob) : null);
        }, "image/jpeg", 0.85);
      } catch {
        settle(null);
      }
    };
    video.addEventListener("seeked", () => draw(), { once: true });
    video.addEventListener("error", () => settle(null), { once: true });
    // The media fragment rides the src so even a metadata-only preload knows the target frame.
    video.src = `${url}#t=0.1`;
  });
}

import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import packageJson from "../../package.json";
import "./globals.css";

/** The app's static build notes the compiled origin of the site (unused by the layout head itself — the measurement gate lives in the ConsentGate component; kept as the documented build-time flag). */
const SITE_MEASUREMENT = process.env.NEXT_PUBLIC_SITE_MEASUREMENT === "1";
void SITE_MEASUREMENT;

/** The code font, bundled at build time: JetBrains Mono ships as self-hosted woff2 files under src/fonts. */
const jetbrainsMono = localFont({
  src: [
    { path: "../fonts/JetBrainsMono-Variable.woff2", weight: "100 800", style: "normal" },
    { path: "../fonts/JetBrainsMono-Italic-Variable.woff2", weight: "100 800", style: "italic" },
  ],
  variable: "--font-mono",
  display: "swap",
  preload: true,
});

/** The app-wide metadata (SEO + social cards per the Execution Protocol). */
export const metadata: Metadata = {
  title: { default: "DupeXam — the local-first duplicate file workbench", template: "%s · DupeXam" },
  description: "A local-first, browser-based duplicate file workbench: multi-stage checksum verification, matching scores, 21 selection strategies, recovery files and audit logging — restyled as an IDE.",
  applicationName: "DupeXam",
  authors: [{ name: "Hossam Magdy Balaha", url: "https://hossambalaha.github.io/" }],
  keywords: ["duplicate files", "deduplication", "sha256", "file system access api", "local-first", "ide"],
  robots: { index: true, follow: true },
  metadataBase: new URL("https://hossambalaha.github.io/DupeXam/"),
  alternates: { canonical: "./" },
  openGraph: { title: "DupeXam", description: "The local-first duplicate file workbench — scan, verify, select, act.", type: "website", siteName: "DupeXam", url: "./", images: [{ url: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/og-image.png`, width: 1200, height: 630, alt: "DupeXam — the local-first duplicate file workbench" }] },
  twitter: { card: "summary_large_image", title: "DupeXam", description: "The local-first duplicate file workbench.", images: [`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/og-image.png`] },
  // The icon + manifest suite (metadata-managed so the Pages basePath resolves every link; the raw root-absolute <link> tags 404'd under /DupeXam/).
  manifest: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/site.webmanifest`,
  icons: {
    icon: [
      { url: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/favicon.ico`, sizes: "any" },
      { url: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/logo.svg`, type: "image/svg+xml" },
      { url: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/favicon-96x96.png`, type: "image/png", sizes: "96x96" },
      { url: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/favicon-32x32.png`, type: "image/png", sizes: "32x32" },
      { url: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/favicon-16x16.png`, type: "image/png", sizes: "16x16" },
    ],
    apple: [{ url: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/apple-touch-icon.png`, sizes: "180x180" }],
    other: [{ rel: "mask-icon", url: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/logo.svg`, color: "#0f7b6c" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f8f9" },
    { media: "(prefers-color-scheme: dark)", color: "#0e1116" },
  ],
};

/** The theme bootstrap: reads localStorage before paint to avoid the flash — it sets the data-theme attribute so the [data-theme] palette blocks in globals.css apply from the very first paint. It also stamps the chosen interface locale as data-locale (the settings apply step then loads the locale pack the string accessor reads; the attribute keeps the CSS layer and any language-sensitive styling aware of the active locale from the first paint). */
const BOOT_SCRIPT = `(function(){try{var s=JSON.parse(localStorage.getItem("dupexam.settings.v1")||"{}");var t=s.themeId||"dupexam-light";document.documentElement.dataset.theme=t;var critical={};if(t==="dupexam-dark"){critical={"--bg":"#0e1116","--surface":"#161b22","--surface-hover":"#1f2630","--border":"#2d3540","--text":"#e6edf3","--text-muted":"#8b959f","--primary":"#2dd4a7","--primary-foreground":"#052e22","--success":"#3fb950","--warning":"#d29922","--danger":"#f85149","--background":"#0e1116","--foreground":"#e6edf3","--card":"#161b22","--popover":"#161b22","--secondary":"#1f2630","--muted":"#1f2630","--muted-foreground":"#8b959f","--accent":"#1f2630","--destructive":"#f85149","--input":"#2d3540","--ring":"#2dd4a7"};}else if(t==="dupexam-light"){critical={"--bg":"#f7f8f9","--surface":"#ffffff","--surface-hover":"#eef0f2","--border":"#d7dbe0","--text":"#1c2128","--text-muted":"#5d6673","--primary":"#0f7b6c","--primary-foreground":"#ffffff","--success":"#1a7f37","--warning":"#9a6700","--danger":"#cf222e","--background":"#f7f8f9","--foreground":"#1c2128","--card":"#ffffff","--popover":"#ffffff","--secondary":"#eef0f2","--muted":"#eef0f2","--muted-foreground":"#5d6673","--accent":"#eef0f2","--destructive":"#cf222e","--input":"#d7dbe0","--ring":"#0f7b6c"};}if(critical){var root=document.documentElement.style;for(var k in critical){root.setProperty(k,critical[k]);}}var m=s.themeMode||"light";var dark=(m==="dark")||(m==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);if(dark){document.documentElement.classList.add("dark");}else{document.documentElement.classList.remove("dark");}if(s.fontId){document.documentElement.dataset.font=s.fontId;}if(s.density){document.documentElement.dataset.density=s.density;}if(s.textScale){document.documentElement.style.setProperty("--text-scale",String(s.textScale/100));}if(s.a11y){var a=s.a11y;if(a.highContrast){document.documentElement.dataset.contrast="high";}if(a.reduceMotion||window.matchMedia("(prefers-reduced-motion: reduce)").matches){document.documentElement.dataset.motion="reduced";}if(a.colorBlindMode){document.documentElement.dataset.cvd=a.colorBlindMode;}if(a.dyslexiaFont){document.documentElement.dataset.dyslexia="on";}if(a.largeTargets){document.documentElement.dataset.targets="large";}if(a.underlineLinks){document.documentElement.dataset.links="underline";}if(a.readableSpacing){document.documentElement.dataset.spacing="readable";}if(a.muteColors){document.documentElement.dataset.mutedColors="on";}}if(s.ui){var u=s.ui;if(u.menuTooltips===false){document.documentElement.dataset.tooltips="off";}if(u.hintTooltips===false){document.documentElement.dataset.hints="off";}}if(s.ui&&u.interfaceLocale){document.documentElement.dataset.locale=u.interfaceLocale;}}catch(e){}})();`;

/** The CVD filters (color-blind assistive filters, applied via data-cvd). */
const CvdFilters = () => (
  <svg width="0" height="0" aria-hidden="true" focusable="false" style={{ position: "absolute" }}>
    <defs>
      <filter id="cvd-deuteranopia">
        <feColorMatrix type="matrix" values="0.625 0.375 0 0 0 0.7 0.3 0 0 0 0 0.3 0.7 0 0 0 0 0 1 0" />
      </filter>
      <filter id="cvd-protanopia">
        <feColorMatrix type="matrix" values="0.567 0.433 0 0 0 0.558 0.442 0 0 0 0 0.242 0.758 0 0 0 0 0 1 0" />
      </filter>
      <filter id="cvd-tritanopia">
        <feColorMatrix type="matrix" values="0.95 0.05 0 0 0 0 0.433 0.567 0 0 0 0.475 0.525 0 0 0 0 0 1 0" />
      </filter>
    </defs>
  </svg>
);

/** The root layout: applies the theme/a11y attributes before hydration (no flash). */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* The measurement consent contract: the GTM container is NOT injected here — the ConsentGate component (the site shell) injects it into the DOM only after the visitor explicitly allows measurement (a stored grant), so no third-party script and no measurement cookie ever runs before consent. The CSP below still carries the tag's origins so the post-grant injection works; the /ide/ workbench renders without the marketing shell, so the workbench page never even mounts the gate. */}
        {/* The Windows tile pair (the legacy IE/Edge metas the Metadata API cannot express; the icon + manifest suite rides the metadata.icons — the config link points at public/browserconfig.xml so the mstile icon actually loads). */}
        <meta name="msapplication-TileColor" content="#0f7b6c" />
        <meta name="msapplication-config" content={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/browserconfig.xml`} />
        {/* The document-level hardening (the static export carries these even where HTTP headers are stripped). frame-ancestors is header-only by spec — the framing guard stays in next.config's X-Frame-Options. The connect-src carries the GitHub release origins the download hub's artifact verification fetches (a CSP without them killed every Verify click) and the Google-tag origins the measurement container talks to (the library script, the GA4 collection endpoints). */}
        <meta httpEquiv="Content-Security-Policy" content="default-src 'self'; worker-src 'self'; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://www.googletagmanager.com https://www.google-analytics.com; media-src 'self' blob: data:; font-src 'self' data:; connect-src 'self' blob: https://github.com https://objects.githubusercontent.com https://release-assets.githubusercontent.com https://www.googletagmanager.com https://www.google-analytics.com https://analytics.google.com; object-src 'none'; base-uri 'self'; form-action 'self'" />
        <meta name="referrer" content="strict-origin-when-cross-origin" />
        <meta name="Permissions-Policy" content="camera=(), microphone=(), geolocation=(), interest-cohort=()" />
        {/* The page-level SoftwareApplication card (ONE card per page: the home page used to render this PLUS the root layout's own — two same-name entities with split fields, which crawlers read as conflicting structured data. The layout now carries the complete card — the download URLs and the OS list are global product facts — and this block stays REMOVED from the home page; the richer page card is gone, the layout card below is the single source). */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "SoftwareApplication",
    "image": [`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/og-image.png`],
              name: "DupeXam",
              applicationCategory: "UtilitiesApplication",
              url: "https://hossambalaha.github.io/DupeXam/",
              description: "A local-first, browser-based duplicate file workbench: multi-stage checksum verification, 21 selection strategies, recovery files and audit logging — restyled as an IDE.",
              softwareVersion: packageJson.version,
              operatingSystem: "Web, Windows, macOS, Linux",
              license: "https://opensource.org/licenses/MIT",
              downloadUrl: "https://github.com/HossamBalaha/DupeXam/releases",
              offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
              author: { "@type": "Person", name: "Hossam Magdy Balaha", url: "https://hossambalaha.github.io/" },
            }),
          }}
        />
        {/* The pre-paint theme bootstrap (see the comment on the constant). */}
        <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />
        {/* The frame-buster (the static export cannot deliver X-Frame-Options — GitHub Pages strips headers; the JS guard breaks the page out of any embedding frame, the standard clickjacking defense for static hosting). */}
        <script dangerouslySetInnerHTML={{ __html: "(function(){try{if(window.top!==window.self){window.top.location=window.self.location;}}catch(e){}})();" }} />
      </head>
      <body className={`antialiased ${jetbrainsMono.variable}`}>
        {children}
        <CvdFilters />
        {/* The service-worker registration (localhost/https only, silent failure — the registration URL derives from the build-time NEXT_PUBLIC_BASE_PATH so deep-linked pages register the SAME worker instead of a per-page sw.js 404). */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){if(!('serviceWorker' in navigator))return;var host=location.hostname;if(location.protocol!=='https:'&&host!=='localhost'&&host!=='127.0.0.1'){return;}window.addEventListener('load',function(){var swUrl=location.origin+'${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}'+'/sw.js';navigator.serviceWorker.register(swUrl).catch(function(){});});})();`,
          }}
        />
      </body>
    </html>
 );
}

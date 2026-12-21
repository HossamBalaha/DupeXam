import type { Metadata } from "next";

/** The workbench route's own metadata: the page component is a client component (it owns the whole IDE shell), so this sibling layout carries the route's SEO identity — the title, the description and the canonical that name the WORKBENCH (not the marketing landing), so crawlers no longer read /ide/ as a duplicate of the home page. */
export const metadata: Metadata = {
  title: { absolute: "The duplicate-file workbench · DupeXam" },
  description: "The DupeXam workbench — grant a folder, run the five-stage verification pipeline, and act on the duplicate groups with recoverable dispositions.",
  alternates: { canonical: "/ide/" },
  robots: { index: true, follow: true },
};

/** The workbench route (the layout passes the page through untouched — the shell owns everything). */
export default function IdeLayout({ children }: { children: React.ReactNode }) {
  return children;
}

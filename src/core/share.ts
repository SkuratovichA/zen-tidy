import { match } from "ts-pattern";
import type { SharedTab, TabFacts, UrlMode } from "./domain.ts";

/** Host of a URL without "www.", or "" when it has none (about:, data:, garbage). */
export function hostOf(url: string): string {
  return URL.canParse(url) ? new URL(url).host.replace(/^www\./, "") : "";
}

/** What of an address is shared under a mode. Never the query string or the fragment. */
export function shareableUrl(url: string, mode: UrlMode): string {
  const host = hostOf(url);
  if (!host) return "";
  return match(mode)
    .with("none", () => "")
    .with("host", () => host)
    .with("path", () => {
      const { pathname } = new URL(url);
      return pathname === "/" ? host : host + pathname;
    })
    .exhaustive();
}

export function shareTab({ title, url }: TabFacts, mode: UrlMode): SharedTab {
  const shared = shareableUrl(url, mode);
  return shared ? { title, url: shared } : { title };
}

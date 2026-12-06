import { match } from "ts-pattern";
import { placementOf } from "../core/follow.ts";

const isTab = (target: EventTarget | null): target is ZenTab => target instanceof Element && target.localName === "tab";

/** Moves each newly opened tab next to its opener when the setting says so. Returns the function that stops it. */
export function followOpener(enabled: () => boolean): () => void {
  const onTabOpen = (event: Event): void => {
    const tab = event.target;
    if (!isTab(tab)) return;
    const opener = tab.openerTab ?? null;
    match(placementOf(enabled(), { openerGroup: opener?.group ?? null, ownGroup: tab.group }))
      .with({ kind: "leave" }, () => {})
      .with({ kind: "join" }, ({ group }) => {
        group.addTabs([tab]);
        if (opener) gBrowser.moveTabAfter(tab, opener);
      })
      .exhaustive();
  };
  gBrowser.tabContainer.addEventListener("TabOpen", onTabOpen);
  return () => gBrowser.tabContainer.removeEventListener("TabOpen", onTabOpen);
}

// Where a freshly opened tab belongs, decided from facts alone.

export interface OpenedTab<Group> {
  /** The group or folder of the tab whose page opened this one; null when there is no opener or it sits loose. */
  readonly openerGroup: Group | null;
  /** Where the browser itself put the new tab. */
  readonly ownGroup: Group | null;
}

export type Placement<Group> = { readonly kind: "leave" } | { readonly kind: "join"; readonly group: Group };

/** Zen opens a link from a folder's tab at the top of the sidebar; with the setting on, it joins the opener instead. */
export const placementOf = <Group>(enabled: boolean, opened: OpenedTab<Group>): Placement<Group> =>
  enabled && opened.openerGroup !== null && opened.openerGroup !== opened.ownGroup
    ? { kind: "join", group: opened.openerGroup }
    : { kind: "leave" };

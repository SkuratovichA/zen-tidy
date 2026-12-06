import assert from "node:assert/strict";
import { test } from "node:test";
import { placementOf } from "../src/core/follow.ts";

test("a tab opened from a tab in a folder joins that folder", () => {
  assert.deepEqual(placementOf(true, { openerGroup: "work", ownGroup: null }), { kind: "join", group: "work" });
  assert.deepEqual(placementOf(true, { openerGroup: "work", ownGroup: "other" }), { kind: "join", group: "work" });
});

test("a tab stays where the browser put it when the setting is off, there is no grouped opener, or it is already there", () => {
  assert.deepEqual(placementOf(false, { openerGroup: "work", ownGroup: null }), { kind: "leave" });
  assert.deepEqual(placementOf(true, { openerGroup: null, ownGroup: null }), { kind: "leave" });
  assert.deepEqual(placementOf(true, { openerGroup: "work", ownGroup: "work" }), { kind: "leave" });
});

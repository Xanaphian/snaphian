import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanFx } from "../fx.js";

test("şarkı kartı efekti", () => {
  assert.deepEqual(cleanFx({ mode: "plak", amount: 0.734, d16: false }), { mode: "plak", amount: 0.73, d16: false });
  assert.deepEqual(cleanFx({ mode: "off", d16: true }), { mode: "off", amount: 0.5, d16: true });
  assert.deepEqual(cleanFx({ mode: "uzay", amount: 7 }), { mode: "uzay", amount: 1, d16: false });
  assert.equal(cleanFx({ mode: "off", amount: 0.5, d16: false }), null);
  assert.equal(cleanFx({ mode: "<script>", amount: 0.5 }), null);
  assert.equal(cleanFx({ mode: "plak", d16: "evet" })?.d16, false);
  assert.equal(cleanFx(null), null);
  assert.equal(cleanFx("plak"), null);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../db.js";

test("profil araması: ad ve kimlik, büyük/küçük harf, yasaklılar hariç", () => {
  const s = openDb(":memory:");
  s.upsertUser("spotify:xanaphian", "Xanaphian", null);
  s.upsertUser("spotify:31abcxyz", "xanaphian ikinci", null);
  s.upsertUser("spotify:baska", "Yüzde 100%_", null);
  assert.deepEqual(s.findUsers("XANA").map((u) => u.uid).sort(), ["spotify:31abcxyz", "spotify:xanaphian"]);
  assert.equal(s.findUsers("xanaphian")[0].uid, "spotify:xanaphian"); // tam eşleşme önce
  assert.deepEqual(s.findUsers("31abc").map((u) => u.uid), ["spotify:31abcxyz"]);
  assert.deepEqual(s.findUsers("0%_").map((u) => u.uid), ["spotify:baska"]); // joker karakterler düz metin
  assert.equal(s.findUsers("spotify").length, 0); // önek eşleşmez
  s.setBan("spotify:31abcxyz", true);
  assert.deepEqual(s.findUsers("xana").map((u) => u.uid), ["spotify:xanaphian"]);
});

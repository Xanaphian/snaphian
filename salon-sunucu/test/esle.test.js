// Eşlik et: dinleyen durum gönderir, eşlik eden anında alır; sayfa ve JSON uçları.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { WebSocket } from "ws";

const here = path.dirname(new URL(import.meta.url).pathname);

function stubSpotify() {
  return new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      const id = (req.headers.authorization ?? "").slice(7);
      res.writeHead(id ? 200 : 401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ id, display_name: id.toUpperCase() }));
    });
    s.listen(0, "127.0.0.1", () => resolve(s));
  });
}

async function startSalon(meUrl) {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "salon-"));
  const p = spawn(process.execPath, [path.join(here, "..", "server.js")], {
    env: { ...process.env, SALON_PORT: String(port), SALON_DATA: data, SALON_SECRET: "x".repeat(40), SALON_SPOTIFY_ME: meUrl },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise((r) => p.stdout.on("data", (d) => String(d).includes("dinliyor") && r()));
  return { p, base: `http://127.0.0.1:${port}` };
}

async function auth(base, id) {
  const r = await fetch(`${base}/api/esle-auth`, { method: "POST", body: JSON.stringify({ spotifyToken: id }) });
  assert.equal(r.status, 200);
  return r.json();
}

function sock(base, token) {
  const ws = new WebSocket(base.replace("http", "ws") + "/esle/ws");
  const q = [];
  const waiters = [];
  ws.on("message", (d) => {
    const m = JSON.parse(String(d));
    const w = waiters.findIndex((x) => x.pred(m));
    if (w >= 0) waiters.splice(w, 1)[0].res(m);
    else q.push(m);
  });
  const next = (pred = () => true) =>
    new Promise((res) => {
      const i = q.findIndex(pred);
      if (i >= 0) return res(q.splice(i, 1)[0]);
      waiters.push({ pred, res });
    });
  return new Promise((r) => ws.on("open", () => (ws.send(JSON.stringify({ t: "auth", token, name: "x" })), r({ ws, next, send: (o) => ws.send(JSON.stringify(o)) }))));
}

test("eşlik et akışı", async () => {
  const sp = await stubSpotify();
  const { p, base } = await startSalon(`http://127.0.0.1:${sp.address().port}/me`);
  try {
    const a = await auth(base, "ayse");
    const b = await auth(base, "ben");
    assert.match(a.code, /^[A-Za-z0-9_-]{12}$/);
    assert.notEqual(a.code, b.code);

    const host = await sock(base, a.token);
    assert.equal((await host.next()).code, a.code);
    const fol = await sock(base, b.token);
    await fol.next((m) => m.t === "ready");

    // Dinleyen yokken
    fol.send({ t: "follow", code: a.code });
    let st = await fol.next((m) => m.t === "state");
    assert.equal(st.online, false);

    const s = { uri: "spotify:track:2A5miSOEipyaL1yn68X9rs", name: "Yağmur", artist: "Maya", image: "https://i.scdn.co/image/abc", dur: 177000, pos: 10000, playing: true };
    host.send({ t: "host", name: "Ayşe", s });
    st = await fol.next((m) => m.t === "state" && m.online);
    assert.equal(st.s.uri, s.uri);
    assert.equal(st.name, "Ayşe");
    assert.ok(st.s.pos >= 10000);
    assert.equal((await host.next((m) => m.t === "count" && m.n === 1)).n, 1);

    // Sayfa ve JSON
    const page = await (await fetch(`${base}/esle/${a.code}`)).text();
    assert.ok(page.includes(`naphian://esle/${a.code}`));
    assert.ok(page.includes("spotify:track:2A5miSOEipyaL1yn68X9rs"));
    const j = await (await fetch(`${base}/api/esle/${a.code}`)).json();
    assert.equal(j.s.name, "Yağmur");
    assert.equal((await fetch(`${base}/esle/<script>`)).status, 404);

    // Kötü resim adresi atılır
    host.send({ t: "host", s: { ...s, image: "https://evil.example/x.png", pos: 50000 } });
    st = await fol.next((m) => m.t === "state" && m.s?.pos >= 50000);
    assert.equal(st.s.image, null);

    // Dinleyen çıkınca eşlik edene haber gider
    host.ws.close();
    st = await fol.next((m) => m.t === "state" && !m.online);
    assert.equal(st.s, null);
    fol.ws.close();
  } finally {
    p.kill();
    sp.close();
  }
});

// Cloudflare Worker + KV ("SAYAC" bağlaması). POST /ping {id,v,os} -> günlük kayıt.
// GET /stats?key=<STATS_KEY> -> son 1 / 7 / 30 günün tekil kullanıcı sayısı ve sürüm dağılımı.
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === "POST" && url.pathname === "/ping") {
      const b = await req.json().catch(() => null);
      if (!b || typeof b.id !== "string" || b.id.length < 8 || b.id.length > 64) return new Response("bad", { status: 400 });
      const day = new Date().toISOString().slice(0, 10);
      await env.SAYAC.put(`${day}:${b.id}`, String(b.v || "").slice(0, 16), { expirationTtl: 60 * 86400 });
      return new Response("ok");
    }
    if (url.pathname === "/stats" && url.searchParams.get("key") === env.STATS_KEY) {
      const out = {};
      const seen = { 1: new Set(), 7: new Set(), 30: new Set() };
      const ver = {};
      for (let i = 0; i < 30; i++) {
        const day = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
        let cursor;
        do {
          const r = await env.SAYAC.list({ prefix: day + ":", cursor });
          for (const k of r.keys) {
            const id = k.name.slice(11);
            for (const n of [1, 7, 30]) if (i < n) seen[n].add(id);
            if (i < 7) ver[id] = (await env.SAYAC.get(k.name)) || "?";
          }
          cursor = r.list_complete ? undefined : r.cursor;
        } while (cursor);
      }
      out.gunluk = seen[1].size; out.haftalik = seen[7].size; out.aylik = seen[30].size;
      out.surumler = Object.values(ver).reduce((a, v) => ((a[v] = (a[v] || 0) + 1), a), {});
      return Response.json(out);
    }
    return new Response("not found", { status: 404 });
  },
};

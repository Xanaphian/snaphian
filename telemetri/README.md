Anonim kullanım sayacı. Kurulum: `wrangler kv namespace create SAYAC`, `wrangler.toml`'a bağla,
`wrangler secret put STATS_KEY`, `wrangler deploy`. Çıkan adresi `src-tauri/src/lib.rs` içindeki
`USAGE_URL` sabitine `https://.../ping` olarak yaz. Sayılar: `GET /stats?key=...`.

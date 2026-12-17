// SQLite katmanı: kullanıcılar, mesajlar, bildirimler.
import Database from "better-sqlite3";

export function openDb(file) {
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      uid        TEXT PRIMARY KEY,          -- Spotify kullanıcı kimliği
      name       TEXT NOT NULL,
      avatar     TEXT,
      banned     INTEGER NOT NULL DEFAULT 0,
      muted_until INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      seen_at    INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messages (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      uid       TEXT,                       -- sistem mesajında NULL
      name      TEXT NOT NULL,
      kind      TEXT NOT NULL,              -- text | track | image | system
      text      TEXT NOT NULL DEFAULT '',
      reply_to  INTEGER,
      track     TEXT,                       -- JSON
      image     TEXT,                       -- dosya adı
      ts        INTEGER NOT NULL,
      deleted   INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS messages_ts ON messages(ts);
    CREATE TABLE IF NOT EXISTS reports (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      message_id INTEGER NOT NULL,
      reporter   TEXT NOT NULL,
      ts         INTEGER NOT NULL,
      UNIQUE(message_id, reporter)
    );
  `);

  const q = {
    getUser: db.prepare("SELECT * FROM users WHERE uid = ?"),
    insUser: db.prepare("INSERT INTO users (uid, name, avatar, created_at, seen_at) VALUES (@uid, @name, @avatar, @now, @now)"),
    updUser: db.prepare("UPDATE users SET name = @name, avatar = @avatar, seen_at = @now WHERE uid = @uid"),
    findUsers: db.prepare(
      "SELECT uid, name, avatar FROM users WHERE banned = 0 AND (name LIKE @like ESCAPE '\\' OR uid LIKE @uidLike ESCAPE '\\') ORDER BY (lower(name) = lower(@q)) DESC, seen_at DESC LIMIT @limit",
    ),
    setBan: db.prepare("UPDATE users SET banned = ? WHERE uid = ?"),
    setMute: db.prepare("UPDATE users SET muted_until = ? WHERE uid = ?"),
    insMsg: db.prepare(
      "INSERT INTO messages (uid, name, kind, text, reply_to, track, image, ts) VALUES (@uid, @name, @kind, @text, @reply_to, @track, @image, @ts)",
    ),
    getMsg: db.prepare("SELECT * FROM messages WHERE id = ?"),
    latest: db.prepare("SELECT * FROM messages WHERE deleted = 0 ORDER BY id DESC LIMIT ?"),
    before: db.prepare("SELECT * FROM messages WHERE deleted = 0 AND id < ? ORDER BY id DESC LIMIT ?"),
    delMsg: db.prepare("UPDATE messages SET deleted = 1, text = '', track = NULL, image = NULL WHERE id = ?"),
    report: db.prepare("INSERT OR IGNORE INTO reports (message_id, reporter, ts) VALUES (?, ?, ?)"),
    oldImages: db.prepare("SELECT id, image FROM messages WHERE image IS NOT NULL AND ts < ?"),
    clearImage: db.prepare("UPDATE messages SET image = NULL, deleted = CASE WHEN kind = 'image' AND text = '' THEN 1 ELSE deleted END WHERE id = ?"),
    purgeOld: db.prepare("DELETE FROM messages WHERE ts < ?"),
  };

  return {
    db,
    /** Kullanıcıyı ekler ya da günceller. İlk kez görülüyorsa isNew: true döner. */
    upsertUser(uid, name, avatar) {
      const now = Date.now();
      const row = q.getUser.get(uid);
      if (!row) {
        q.insUser.run({ uid, name, avatar, now });
        return { user: q.getUser.get(uid), isNew: true };
      }
      q.updUser.run({ uid, name, avatar, now });
      return { user: q.getUser.get(uid), isNew: false };
    },
    getUser: (uid) => q.getUser.get(uid),
    /** Ada ya da Spotify kimliğine göre kullanıcı arar (profil araması için). */
    findUsers(text, limit = 10) {
      const esc = String(text).replace(/[\\%_]/g, (c) => "\\" + c);
      return q.findUsers.all({ q: text, like: `%${esc}%`, uidLike: `spotify:%${esc}%`, limit });
    },
    setBan: (uid, on) => q.setBan.run(on ? 1 : 0, uid),
    setMute: (uid, until) => q.setMute.run(until, uid),
    addMessage(m) {
      const info = q.insMsg.run({ reply_to: null, track: null, image: null, text: "", ...m });
      return q.getMsg.get(info.lastInsertRowid);
    },
    getMessage: (id) => q.getMsg.get(id),
    history(beforeId, limit) {
      const rows = beforeId ? q.before.all(beforeId, limit) : q.latest.all(limit);
      return rows.reverse();
    },
    deleteMessage: (id) => q.delMsg.run(id),
    report: (id, reporter) => q.report.run(id, reporter, Date.now()),
    /** Süresi dolan fotoğrafları ve mesajları temizler; silinecek dosya adlarını döner. */
    cleanup(imageMaxAgeMs, messageMaxAgeMs) {
      const now = Date.now();
      const files = [];
      db.transaction(() => {
        for (const r of q.oldImages.all(now - imageMaxAgeMs)) {
          files.push(r.image);
          q.clearImage.run(r.id);
        }
        q.purgeOld.run(now - messageMaxAgeMs);
      })();
      return files;
    },
  };
}

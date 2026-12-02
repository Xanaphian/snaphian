// Açılışta erişim kodu: kod ikilide düz yazı olarak durmaz, yalnızca SHA-256 özeti tutulur.
// Not: istemci tarafı bir denetimdir; kararlı biri aşabilir, amaç kodu bilmeyenleri durdurmaktır.
const SALT = "snaphian-erisim:";
const HASH = "66728d442e464a861f73463349e43e17423a9ef7c51dad72eb6e67d3e8f2169d";

export async function checkAccessCode(input: string): Promise<boolean> {
  const norm = input.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!norm) return false;
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(SALT + norm));
  const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return hex === HASH;
}

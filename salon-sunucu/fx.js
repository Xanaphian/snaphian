// Şarkı kartındaki efekt bilgisi: paylaşan kişinin o an açık olan ses efekti.
// Yalnız uygulamadaki bilinen efektler kabul edilir; efekt yoksa kartta alan hiç olmaz.
export const FX_MODES = new Set(["plak", "kaset", "radyo", "salon", "bas", "lofi", "gramofon", "konser", "telefon", "sualti", "oyun", "eko", "uzay", "robot", "megafon", "ruya"]);

/** { mode, amount 0..1, d16 } ya da null (efekt kapalı / geçersiz). */
export function cleanFx(fx) {
  if (!fx || typeof fx !== "object") return null;
  const mode = typeof fx.mode === "string" && FX_MODES.has(fx.mode) ? fx.mode : "off";
  const d16 = fx.d16 === true;
  if (mode === "off" && !d16) return null;
  const a = Number(fx.amount);
  const amount = Number.isFinite(a) ? Math.round(Math.min(1, Math.max(0, a)) * 100) / 100 : 0.5;
  return { mode, amount, d16 };
}

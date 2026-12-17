import { defineConfig } from "vite";
import preact from "@preact/preset-vite";
import pkg from "./package.json" with { type: "json" };

export default defineConfig({
  plugins: [preact()],
  // Yama notlarında "bu sürüm" için
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  envPrefix: ["VITE_", "TAURI_"],
  build: {
    target: "es2022",
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    // AudioWorklet modülleri data: adresinden yüklenemez (CSP script-src 'self'):
    // küçük de olsalar ayrı dosya olarak kalsınlar.
    assetsInlineLimit: (file: string) => (/worklet/.test(file) ? false : undefined),
  },
});

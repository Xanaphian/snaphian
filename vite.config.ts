import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

export default defineConfig({
  plugins: [preact()],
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

// @lovable.dev/vite-tanstack-config already includes tanstackStart, viteReact, tailwindcss, tsConfigPaths,
// nitro, env injection, @ alias and sandbox detection — do NOT add them manually.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  tanstackStart: {
    server: { entry: "server" },
  },
  vite: {
    plugins: [
      VitePWA({
        strategies: "generateSW",
        registerType: "autoUpdate",
        injectRegister: null,
        devOptions: { enabled: false },
        filename: "sw.js",
        outDir: "dist/client",
        manifest: false,
        workbox: {
          navigateFallback: null,
          globPatterns: ["**/*.{js,css,svg,png,jpg,woff2}"],
          runtimeCaching: [
            {
              urlPattern: ({ request, url }) => request.mode === "navigate" && !url.pathname.startsWith("/~oauth"),
              handler: "NetworkFirst",
            },
            {
              urlPattern: ({ url }) => url.pathname === "/config.js" || url.pathname === "/manifest.webmanifest",
              handler: "NetworkFirst",
              options: { cacheName: "pointage-config" },
            },
          ],
        },
      }),
    ],
  },
});

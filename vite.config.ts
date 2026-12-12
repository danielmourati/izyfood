import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { VitePWA } from "vite-plugin-pwa";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const isDesktop = process.env.BUILD_TARGET === "desktop";

  return {
    base: isDesktop ? "./" : "/",
    server: {
      hmr: {
        overlay: false,
      },
    },
    plugins: [
      react(),
      mode === "development" && componentTagger(),
      !isDesktop &&
        VitePWA({
          registerType: "autoUpdate",
          injectRegister: null,
          filename: "sw.js",
          manifest: {
            name: "Degust PDV",
            short_name: "Degust",
            lang: "pt-BR",
            start_url: "/",
            display: "standalone",
            background_color: "#ffffff",
            theme_color: "#dc2626",
            icons: [
              { src: "/favicon.png", sizes: "192x192", type: "image/png" },
              { src: "/logo.png", sizes: "512x512", type: "image/png" },
            ],
          },
          workbox: {
            globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
            maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
            navigateFallback: "/index.html",
            navigateFallbackDenylist: [/^\/rest\//, /^\/auth\//, /^\/functions\//, /^\/realtime\//],
            runtimeCaching: [
              {
                urlPattern: /\/(rest|auth|functions|realtime)\/v1\//i,
                handler: "NetworkOnly",
              },
              {
                urlPattern: /\.(?:png|jpg|jpeg|webp|svg|gif)$/i,
                handler: "StaleWhileRevalidate",
                options: {
                  cacheName: "degust-images",
                  expiration: { maxEntries: 120, maxAgeSeconds: 7 * 24 * 60 * 60 },
                },
              },
              {
                urlPattern: /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\/.*/i,
                handler: "StaleWhileRevalidate",
                options: {
                  cacheName: "degust-fonts",
                  expiration: { maxEntries: 30, maxAgeSeconds: 30 * 24 * 60 * 60 },
                },
              },
            ],
          },
        }),
    ].filter(Boolean),
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
  };
});

import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vite";

// GitHub Pages serves the build under /first-morning/. `vite preview` runs
// with command "serve", so it needs the same base to find the built assets;
// the dev server stays at /.
export default defineConfig(({ command, isPreview }) => ({
  base: command === "build" || isPreview ? "/first-morning/" : "/",
  plugins: [solid()],
}));

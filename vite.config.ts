import { defineConfig } from "vite";

// Relative base so the build works on GitHub Pages under /<repo>/ without
// hardcoding the repository name. Hash routing (#/c/CODE) avoids server rewrites.
export default defineConfig({
  base: "./",
});

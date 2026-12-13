/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["**/*.test.ts", "**/*.test.tsx", "**/*.test.mjs"],
    /* Deze lijst vervangt de standaardlijst van vitest, dus node_modules staat er zelf in: op elke
       diepte, want een tweede app of een pakket in de repo heeft zijn eigen map. */
    exclude: [
      "**/node_modules/**",
      ".next/**",
      // De uitvoer van `vercel build` en `vercel pull`: een kopie van de code, met haar tests.
      ".vercel/**",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
      "docs/**",
      "e2e/**",
      // De bronbestanden van opt-in modules; hun tests draaien in het gouden project.
      "template/modules/**",
      ".template-backup/**",
      // Werkmappen van Claude Code: volledige kopieën van de repo, met hun eigen tests.
      ".claude/worktrees/**",
    ],
    environment: "node",
  },
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
});

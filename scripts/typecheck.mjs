#!/usr/bin/env node
/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
/**
 * De typecheck, met genoeg geheugen voor een groot project.
 *
 * Gebruik: pnpm typecheck
 *
 * Node geeft zichzelf standaard ongeveer 2 tot 4 GB, afhankelijk van de machine. De typecheck van
 * een groot project (duizenden bestanden, honderden tabellen) heeft meer nodig en stopt dan met
 * "JavaScript heap out of memory". Dit script geeft `tsc` 6 GB als bovengrens: geen reservering, hij
 * gebruikt wat hij nodig heeft.
 *
 * Staat er al een grens in `NODE_OPTIONS`, dan wint die. Zo stelt de CI hem in met de repo-variabele
 * `CI_NODE_OPTIONS`, en een ontwikkelaar met `NODE_OPTIONS=--max-old-space-size=8192 pnpm typecheck`.
 * Een vlag op de opdrachtregel zou die instelling overstemmen; daarom staat hij hier en niet in het
 * script van `package.json`.
 */
import { spawnSync } from "node:child_process";

const DEFAULT_HEAP = "--max-old-space-size=6144";
const given = process.env.NODE_OPTIONS ?? "";
const options = /--max[-_]old[-_]space[-_]size/.test(given) ? given : `${given} ${DEFAULT_HEAP}`.trim();

const result = spawnSync(process.execPath, ["node_modules/typescript/bin/tsc", "--noEmit", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, NODE_OPTIONS: options },
});
if (result.error !== undefined) {
  console.error(`De typecheck kon niet starten: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);

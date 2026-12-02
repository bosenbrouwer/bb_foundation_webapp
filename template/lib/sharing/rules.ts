/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
/**
 * Welke bestanden de app voor kennisdeling uit een project ophaalt (besluit D37). Dezelfde regels als
 * de ophaalworkflow van de beheerder van het template; `pnpm template:sharing` laat ze hier zien.
 *
 *   own                een bestand dat de lock niet kent: door het project geschreven
 *   seed               een seed die het project invulde (SPEC, schema, acties, labels)
 *   template-changed   een bestand van het template dat het project veranderde of overnam
 *
 * Wat nooit meegaat: onveranderde bestanden van het template, lockfiles, `examples/`, de migraties
 * van het template, `docs/bronnen/` (alleen geteld) en alles uit `.sharingignore` (alleen geteld).
 */
import { createHash } from "node:crypto";
import type { Lock, LockedFile } from "../lock";

export const MAX_FILE_BYTES = 1024 * 1024;
export const IGNORE_FILE = ".sharingignore";

const EXCLUDED_FILES = new Set(["template.lock.json", "pnpm-lock.yaml", "package-lock.json", "yarn.lock", ".github/workflows/template-ci.yml", ".terugmelding.md"]);
const EXCLUDED_DIRS = ["examples/", "node_modules/", ".next/", ".vercel/", ".template-backup/"];
const PRIVATE_DIRS = ["docs/bronnen/", "bronnen/"];
const MIGRATIONS_DIR = "lib/db/migrations/";
const MIGRATION_SNAPSHOT = /^lib\/db\/migrations\/meta\/\d{4}_snapshot\.json$/;

export type Origin = "own" | "seed" | "template-changed";

export interface SelectedFile {
  readonly path: string;
  readonly origin: Origin;
  readonly text: string;
}

export interface SkippedFile {
  readonly path: string;
  readonly why: string;
}

export interface Selection {
  readonly selected: readonly SelectedFile[];
  readonly skipped: readonly SkippedFile[];
  readonly counts: { readonly sharingignore: number; readonly private: number };
}

function sha256(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

function normalised(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("utf8").replace(/^﻿/, "").replace(/\r\n?/g, "\n");
}

function unchanged(bytes: Uint8Array, hash: string | null | undefined): boolean {
  if (typeof hash !== "string") return false;
  return hash === sha256(Buffer.from(normalised(bytes), "utf8")) || hash === sha256(bytes);
}

/** Een seed die het project nooit aanraakte: gelijk aan zijn bron of aan de neutrale versie. */
function untouchedSeed(bytes: Uint8Array, entry: LockedFile): boolean {
  return unchanged(bytes, entry.sourceHash) || unchanged(bytes, entry.shippedHash);
}

export function isBinary(bytes: Uint8Array): boolean {
  return bytes.subarray(0, 8000).includes(0);
}

function templateMigrationPaths(lock: Lock): Set<string> {
  const paths = new Set<string>();
  for (const applied of Object.values(lock.modules)) {
    for (const name of applied.migrations) {
      paths.add(`${MIGRATIONS_DIR}${name}.sql`);
      paths.add(`${MIGRATIONS_DIR}down/${name}.sql`);
    }
  }
  return paths;
}

function escapeRegExp(character: string): string {
  return character.replace(/[.+^${}()|[\]\\]/g, "\\$&");
}

/**
 * Een regel uit `.sharingignore`, zoals in `.gitignore`: `map/` is een map, een patroon met een
 * schuine streep staat vast aan de wortel, een zonder past overal, `*` blijft binnen een map en `**`
 * gaat door mappen heen. Uitzonderingen met `!` worden niet ondersteund.
 */
export function globToRegExp(pattern: string): RegExp {
  let body = pattern.replace(/\\/g, "/");
  const folderOnly = body.endsWith("/");
  if (folderOnly) body = body.slice(0, -1);
  const anchored = body.startsWith("/") || body.includes("/");
  if (body.startsWith("/")) body = body.slice(1);
  let source = "";
  for (let index = 0; index < body.length; index += 1) {
    const character = body.charAt(index);
    if (character === "*" && body.charAt(index + 1) === "*") {
      if (body.charAt(index + 2) === "/") {
        source += "(?:.*/)?";
        index += 2;
      } else {
        source += ".*";
        index += 1;
      }
    } else if (character === "*") source += "[^/]*";
    else if (character === "?") source += "[^/]";
    else source += escapeRegExp(character);
  }
  /* Geen injectie: het patroon komt uit .sharingignore van het project zelf, en elk teken behalve * en ? is geëscaped. */
  // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp
  return new RegExp(`${anchored ? "^" : "^(?:.*/)?"}${source}${folderOnly ? "/.*" : "(?:/.*)?"}$`);
}

export function ignoreMatcher(text: string): (path: string) => boolean {
  const rules = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#") && !line.startsWith("!"))
    .map(globToRegExp);
  return (path) => rules.some((rule) => rule.test(path));
}

/**
 * @param files elk bestand van de commit, op pad
 * @param oversized paden die te groot waren om te lezen
 */
export function selectFiles(files: ReadonlyMap<string, Uint8Array>, lock: Lock, oversized: readonly string[] = []): Selection {
  const migrations = templateMigrationPaths(lock);
  const ignoreBytes = files.get(IGNORE_FILE);
  const ignored = ignoreMatcher(ignoreBytes === undefined ? "" : normalised(ignoreBytes));
  const selected: SelectedFile[] = [];
  const skipped: SkippedFile[] = [];
  const counts = { sharingignore: 0, private: 0 };

  const excluded = (path: string): boolean =>
    EXCLUDED_FILES.has(path) || EXCLUDED_DIRS.some((dir) => path.startsWith(dir)) || migrations.has(path) || MIGRATION_SNAPSHOT.test(path);

  for (const path of [...files.keys()].sort()) {
    const bytes = files.get(path);
    if (bytes === undefined || excluded(path)) continue;
    if (PRIVATE_DIRS.some((dir) => path.startsWith(dir))) {
      counts.private += 1;
      continue;
    }
    const entry = lock.files[path];
    let origin: Origin;
    if (entry === undefined) origin = "own";
    else if (path.startsWith(MIGRATIONS_DIR)) continue;
    else if (entry.class === "seed") {
      if (untouchedSeed(bytes, entry)) continue;
      origin = "seed";
    } else if (unchanged(bytes, entry.hash)) continue;
    else origin = "template-changed";
    if (ignored(path)) {
      counts.sharingignore += 1;
      continue;
    }
    if (isBinary(bytes)) {
      skipped.push({ path, why: "binair bestand" });
      continue;
    }
    selected.push({ path, origin, text: normalised(bytes) });
  }

  for (const path of oversized) {
    const entryClass = lock.files[path]?.class;
    if (excluded(path) || entryClass === "owned" || entryClass === "generated") continue;
    if (PRIVATE_DIRS.some((dir) => path.startsWith(dir))) counts.private += 1;
    else if (ignored(path)) counts.sharingignore += 1;
    else skipped.push({ path, why: "groter dan 1 MB" });
  }
  return { selected, skipped, counts };
}

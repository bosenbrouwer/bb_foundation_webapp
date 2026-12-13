#!/usr/bin/env node
/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
/**
 * Maakt een migratie met drizzle-kit, na één controle vooraf.
 *
 * Gebruik: pnpm db:generate [--name=<naam>] [--custom]
 *
 * drizzle-kit nummert naar het journal en niet naar de bestanden. Loopt de nummering van de
 * bestanden voor, dan overschrijft hij een snapshot die al bestaat, en dat is zonder git niet terug
 * te halen. Dit script weigert in dat geval vóór er iets is geschreven en zegt welke regel in het
 * journal bijgesteld moet worden. Alles achter de opdracht gaat ongewijzigd door naar drizzle-kit,
 * en een vraag van drizzle-kit (hernoemd of nieuw?) komt gewoon in dit venster.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { numberingProblem } from "./lib/migration-rules.mjs";

const DIR = join(process.cwd(), "lib", "db", "migrations");
const journalPath = join(DIR, "meta", "_journal.json");

if (existsSync(journalPath)) {
  const journal = JSON.parse(readFileSync(journalPath, "utf8"));
  const list = (sub) => (existsSync(join(DIR, sub)) ? readdirSync(join(DIR, sub)).map((name) => (sub === "" ? name : `${sub}/${name}`)) : []);
  const problem = numberingProblem(journal.entries ?? [], [...list(""), ...list("down"), ...list("meta")]);
  if (problem !== undefined) {
    console.error(problem);
    console.error("\nEr is niets geschreven.");
    process.exit(1);
  }
}

const result = spawnSync(process.execPath, ["node_modules/drizzle-kit/bin.cjs", "generate", ...process.argv.slice(2)], { stdio: "inherit" });
if (result.error !== undefined) {
  console.error(`drizzle-kit kon niet starten: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);

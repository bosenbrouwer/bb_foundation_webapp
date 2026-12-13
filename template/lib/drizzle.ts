/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
/**
 * De migratie van een module met een databaseschema wordt in het project gegenereerd, niet in het
 * template meegeleverd. De snapshot in `lib/db/migrations/meta/` en het tijdstempel `when` in het
 * journal zijn van het project: een meegeleverde migratie met een verzonnen tijdstempel laat latere
 * migraties stil overslaan (zie lib/db/migrations/README.md). Alleen de baseline van core reist met
 * de wortel mee, want een vers project heeft nog geen eigen migraties om tegen te botsen.
 *
 * Het algoritme per module die nog niet op zijn schemaversie staat:
 *   1. het project heeft geen openstaande drift (anders komt die in onze migratie terecht);
 *   2. de schemabestanden van de module staan in de boom en de schema-index noemt ze;
 *   3. `drizzle-kit generate --name=template_<module>_<versie>`, precies één journalregel erbij
 *      (nul mag: dan was er niets te doen);
 *   4. de terugweg uit het manifest naar `lib/db/migrations/down/<tag>.sql`;
 *   5. bij `custom`: `generate --custom`, de inhoud erin, de terugweg ernaast.
 * Alles via drizzle-kit zelf, met een onbereikbare connectiestring: generate leest alleen bestanden.
 *
 * Een vers project en een module met meer dan één schemaversie: de schemabestanden in de boom zijn
 * die van nu, dus de migratie van versie 1 bevat alles en voor versie 2 valt er niets meer te
 * genereren. Dat is goed, maar de terugweg van versie 1 kent de tabellen van versie 2 niet. Daarom
 * krijgt de terugweg van die eerste migratie de terugweg van elke latere versie ervoor gezet, in
 * omgekeerde volgorde: zo draait ze alles terug wat de migratie maakte. Een bestaand project krijgt
 * voor versie 2 gewoon een eigen migratie met haar eigen terugweg.
 *
 * Twee modules die al tabellen hebben en in dezelfde update allebei een nieuwe schemaversie krijgen:
 * de schemabestanden van allebei staan dan al in hun nieuwe vorm in de boom, en de vorige vorm is er
 * niet meer. Beide blijven daarom de hele ronde in de schema-index (`indexAtStart`). Liet de index de
 * tweede weg tot zij aan de beurt was, dan zag drizzle-kit haar tabellen verdwijnen en schreef het
 * `DROP TABLE ... CASCADE` in de migratie van de eerste, met de data erbij. Nu komt de wijziging van de
 * tweede in de migratie van de eerste terecht, valt er voor de tweede niets meer te genereren, en
 * gaat haar terugweg in die migratie voorop, net als bij twee versies van één module. Alleen een
 * module die nog geen schema had, wacht buiten de index op haar beurt: zo staan haar tabellen in
 * haar eigen migratie.
 *
 * Een migratie van het template gooit nooit een tabel weg. Doet een gegenereerde dat toch, dan klopt
 * de index of een snapshot niet en weigert `assertNoDroppedTables` verder te gaan.
 *
 * Dit bestand raakt nooit een database.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readText, writeText } from "./files";
import type { ModuleManifest } from "./manifest";

/* Geen geheim: een adres waar niets luistert, zodat drizzle-kit alleen bestanden leest. */
// secretlint-disable-next-line
export const UNREACHABLE_URL = "postgres://template-apply:none@127.0.0.1:1/none";
export const MIGRATIONS_DIR = "lib/db/migrations";

/** De naam van de variabele waarmee een groot project drizzle-kit meer tijd geeft, in milliseconden. */
export const TIMEOUT_ENV = "DRIZZLE_KIT_TIMEOUT_MS";
const DEFAULT_TIMEOUT_MS = 60_000;

/** Puur: de tijd die drizzle-kit krijgt. Een waarde die geen heel aantal milliseconden boven nul is, telt niet. */
export function drizzleTimeoutMs(env: Readonly<Record<string, string | undefined>> = process.env): number {
  const raw = env[TIMEOUT_ENV];
  if (raw === undefined || !/^\d+$/.test(raw.trim())) return DEFAULT_TIMEOUT_MS;
  const value = Number(raw.trim());
  return Number.isSafeInteger(value) && value > 0 ? value : DEFAULT_TIMEOUT_MS;
}

export class DrizzleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DrizzleError";
  }
}

export interface SchemaStep {
  readonly version: number;
  readonly down: string;
  readonly custom: string | null;
  readonly customDown: string | null;
}

export interface GeneratedMigration {
  readonly tag: string;
  readonly kind: "generated" | "custom";
  /** Of drizzle-kit deze run iets schreef; false als de tag al in het journal stond. */
  readonly fresh: boolean;
}

/**
 * De schemaversies van een module die dit project nog niet heeft en waar het manifest een migratie
 * voor kent. Een versie zonder migratie in het manifest reist met de wortel mee (de baseline van
 * core) en telt als aanwezig.
 */
export function pendingSchemaSteps(module: ModuleManifest, appliedVersion: number): SchemaStep[] {
  const steps: SchemaStep[] = [];
  for (let version = appliedVersion + 1; version <= module.schemaVersion; version += 1) {
    const entry = module.migrations[String(version)];
    if (entry === undefined) continue;
    steps.push({ version, down: entry.down, custom: entry.custom, customDown: entry.customDown });
  }
  return steps;
}

/**
 * Puur: de modules die vanaf het begin van de ronde in de schema-index staan. Dat is alles wat al
 * tabellen heeft, ook een module die deze ronde een nieuwe schemaversie krijgt. Alleen een module
 * zonder schema tot nu toe (versie 0) wacht op haar beurt. Zie de kop van dit bestand.
 */
export function indexAtStart(applied: readonly string[], schemaPending: readonly string[], appliedVersion: (name: string) => number): string[] {
  return applied.filter((name) => !schemaPending.includes(name) || appliedVersion(name) > 0);
}

/** Puur: de tabellen die een migratie weggooit, zoals drizzle-kit ze schrijft. */
export function droppedTables(sql: string): string[] {
  const names: string[] = [];
  for (const match of sql.matchAll(/\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?((?:"[^"]+"|[A-Za-z_][\w$]*)(?:\s*\.\s*(?:"[^"]+"|[A-Za-z_][\w$]*))?)/gi)) {
    const name = match[1];
    if (name !== undefined) names.push(name.replace(/"/g, "").replace(/\s+/g, ""));
  }
  return names;
}

export function hasDrizzleKit(root: string): boolean {
  return existsSync(join(root, "node_modules", "drizzle-kit", "bin.cjs"));
}

export function journalTags(root: string): string[] {
  const path = join(root, MIGRATIONS_DIR, "meta", "_journal.json");
  if (!existsSync(path)) return [];
  const journal = JSON.parse(readFileSync(path, "utf8")) as { entries?: { tag?: string }[] };
  return (journal.entries ?? []).map((entry) => entry.tag ?? "").filter((tag) => tag !== "");
}

export interface NumberingCollision {
  /** Het nummer dat drizzle-kit aan de volgende migratie geeft. */
  readonly next: number;
  /** Het hoogste nummer dat al in de map staat. */
  readonly highest: number;
  /** Bestanden met een nummer vanaf `next`, gesorteerd. */
  readonly taken: readonly string[];
}

/**
 * Puur: botst het nummer van de volgende migratie met wat er al staat?
 *
 * drizzle-kit nummert niet naar de hoogste bestandsnaam maar naar het journal: de `idx` van de
 * laatste regel plus één. Loopt de nummering van de bestanden daarop voor (migraties samengevoegd,
 * een regel uit het journal gehaald, met de hand hernummerd), dan krijgt de nieuwe migratie een nummer
 * dat al bestaat en overschrijft drizzle-kit `meta/<nummer>_snapshot.json`. Daarna is de keten van
 * snapshots stuk en meldt een volgende generate "collision".
 *
 * @param entries de regels van het journal, in volgorde
 * @param files bestandsnamen uit de map met migraties, uit `down/` en uit `meta/`
 */
export function numberingCollision(entries: readonly { readonly idx?: number }[], files: readonly string[]): NumberingCollision | undefined {
  const last = entries[entries.length - 1];
  const next = last === undefined ? 0 : typeof last.idx === "number" ? last.idx + 1 : entries.length;
  const numbered = files.flatMap((file) => {
    const match = /^(\d{4,})_/.exec(file.slice(file.lastIndexOf("/") + 1));
    return match === null ? [] : [{ file, number: Number(match[1]) }];
  });
  const taken = numbered.filter((one) => one.number >= next);
  if (taken.length === 0) return undefined;
  return { next, highest: Math.max(...taken.map((one) => one.number)), taken: taken.map((one) => one.file).sort() };
}

const pad = (value: number): string => String(value).padStart(4, "0");

/**
 * Weigert vóór drizzle-kit iets schrijft als het volgende nummer al bestaat. Overschrijven is niet
 * terug te draaien zonder git, en het herstel is handwerk; weigeren kost één regel in het journal.
 */
export function assertNumberingFree(root: string): void {
  const dir = join(root, MIGRATIONS_DIR);
  const journalPath = join(dir, "meta", "_journal.json");
  if (!existsSync(journalPath)) return;
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries?: { idx?: number }[] };
  const list = (sub: string): string[] => (existsSync(join(dir, sub)) ? readdirSync(join(dir, sub)).map((name) => (sub === "" ? name : `${sub}/${name}`)) : []);
  const collision = numberingCollision(journal.entries ?? [], [...list(""), ...list("down"), ...list("meta")]);
  if (collision === undefined) return;
  const examples = collision.taken.slice(0, 3).join(", ");
  throw new DrizzleError(
    [
      `De nummering van de migraties loopt voor op het journal. drizzle-kit zou de volgende migratie ${pad(collision.next)} noemen, maar ${collision.taken.length === 1 ? "dat nummer bestaat" : "nummers vanaf daar bestaan"} al (${examples}${collision.taken.length > 3 ? ", ..." : ""}). drizzle-kit overschrijft dan een bestaande snapshot in meta/, of zet de nieuwe tussen de oude, en de keten van snapshots breekt.`,
      `Er is niets geschreven. Zet in ${MIGRATIONS_DIR}/meta/_journal.json de "idx" van de laatste regel op ${collision.highest}, commit, en draai de opdracht opnieuw: de volgende migratie heet dan ${pad(collision.highest + 1)}. Het veld idx bepaalt alleen het nummer van een nieuwe migratie; welke migraties al gedraaid zijn, leest de migrator uit de tijdstempels.`,
    ].join("\n"),
  );
}

/** De naam die drizzle-kit achter het volgnummer zet. Een koppelteken in een modulenaam wordt een liggend streepje. */
export function migrationName(moduleName: string, version: number, custom = false): string {
  return `template_${moduleName.replace(/-/g, "_")}_${version}${custom ? "_custom" : ""}`;
}

function runDrizzleKit(root: string, args: readonly string[]): { readonly ok: boolean; readonly output: string } {
  const result = spawnSync(process.execPath, ["node_modules/drizzle-kit/bin.cjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: drizzleTimeoutMs(),
    env: { ...process.env, DATABASE_URL: UNREACHABLE_URL, DATABASE_URL_UNPOOLED: UNREACHABLE_URL },
  });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
  if (result.error !== undefined) return { ok: false, output: `${output}\n${result.error.message}\n${timeoutHint(result.error)}`.trim() };
  return { ok: result.status === 0, output };
}

/** Wat te doen als drizzle-kit niet op tijd klaar was: het kan traag zijn, of op een vraag wachten. */
function timeoutHint(error: Error): string {
  if (!/ETIMEDOUT/.test(`${(error as NodeJS.ErrnoException).code ?? ""} ${error.message}`)) return "";
  return [
    `drizzle-kit was na ${drizzleTimeoutMs() / 1000} seconden niet klaar. Twee oorzaken:`,
    `  1. een groot schema met veel snapshots: geef meer tijd met ${TIMEOUT_ENV}, bijvoorbeeld ${TIMEOUT_ENV}=300000;`,
    "  2. drizzle-kit wacht op een antwoord (is deze kolom hernoemd of nieuw?): draai pnpm db:generate zelf in een terminal en beantwoord de vraag.",
  ].join("\n");
}

/**
 * Het project heeft geen drift van zichzelf: `drizzle-kit generate` zonder naam mag niets opleveren.
 * Levert het wel iets op, dan staat die migratie nu in de werkmap en is dat de eerste zorg van het
 * project, niet van het template.
 */
export function assertNoDrift(root: string): void {
  if (!existsSync(join(root, MIGRATIONS_DIR, "meta", "_journal.json"))) {
    throw new DrizzleError(`${MIGRATIONS_DIR}/meta/_journal.json ontbreekt. Een project uit het template heeft de baseline-migraties; is deze map per ongeluk weggegooid?`);
  }
  assertNumberingFree(root);
  const before = journalTags(root);
  const result = runDrizzleKit(root, ["generate"]);
  if (!result.ok) throw new DrizzleError(`drizzle-kit generate mislukte bij de driftcontrole:\n${result.output}`);
  const added = journalTags(root).filter((tag) => !before.includes(tag));
  if (added.length > 0) {
    throw new DrizzleError(
      `Het schema van dit project loopt voor op zijn migraties: drizzle-kit maakte zojuist ${added.join(", ")}. Bekijk die migratie, schrijf de terugweg in ${MIGRATIONS_DIR}/down/, commit, en draai pnpm template:apply daarna opnieuw.`,
    );
  }
}

/**
 * Eén schemaversie van één module: de gegenereerde migratie plus de terugweg, en als het manifest
 * dat zegt een custom migratie erachter. Staat de tag al in het journal (de lock was weg, of een
 * eerdere run stopte na het genereren), dan wordt er niets opnieuw gegenereerd en alleen de terugweg
 * aangevuld als die ontbreekt.
 *
 * `absorbedBy` is de migratie van een eerdere schemaversie van dezelfde module uit dezelfde run. Valt
 * er voor deze versie niets te genereren, dan zat haar schema al in die migratie en gaat haar
 * terugweg daar voorop (zie de kop van dit bestand).
 */
export function generateModuleMigration(root: string, sourceRoot: string, moduleName: string, step: SchemaStep, absorbedBy?: string): GeneratedMigration[] {
  const results: GeneratedMigration[] = [];

  const generated = generateOne(root, migrationName(moduleName, step.version), null);
  if (generated !== undefined) {
    if (generated.fresh) assertNoDroppedTables(root, generated.tag);
    ensureDown(root, sourceRoot, generated.tag, step.down);
    results.push({ ...generated, kind: "generated" });
  } else if (absorbedBy !== undefined) {
    prependDown(root, sourceRoot, absorbedBy, step.down);
  }

  if (step.custom !== null) {
    if (step.customDown === null) throw new DrizzleError(`Module ${moduleName}, schemaversie ${step.version}: custom zonder customDown in het manifest.`);
    const custom = generateOne(root, migrationName(moduleName, step.version, true), readText(join(sourceRoot, step.custom)));
    if (custom === undefined) throw new DrizzleError(`drizzle-kit maakte geen custom migratie voor ${moduleName} ${step.version}.`);
    ensureDown(root, sourceRoot, custom.tag, step.customDown);
    results.push({ ...custom, kind: "custom" });
  }

  return results;
}

/**
 * Een migratie die het template zojuist liet genereren, gooit geen tabel weg. Doet ze dat wel, dan
 * staat ze in de werkmap en gaat apply niet verder: de lock wordt niet geschreven, en de melding
 * zegt hoe de werkmap terug moet.
 */
function assertNoDroppedTables(root: string, tag: string): void {
  const file = join(root, MIGRATIONS_DIR, `${tag}.sql`);
  if (!existsSync(file)) return;
  const dropped = droppedTables(readText(file));
  if (dropped.length === 0) return;
  throw new DrizzleError(
    [
      `De migratie ${tag} die drizzle-kit zojuist voor het template maakte, gooit ${dropped.length === 1 ? "een tabel" : "tabellen"} weg: ${dropped.join(", ")}. Dat doet een schemaversie van het template nooit: de schema-index of een snapshot in ${MIGRATIONS_DIR}/meta/ klopt niet met de database.`,
      `Draai deze migratie niet en commit haar niet. Zet de werkmap terug naar de laatste commit (git restore . en daarna git clean -fd ${MIGRATIONS_DIR}), en meld dit met de uitvoer van pnpm template:status.`,
    ].join("\n"),
  );
}

/** Eén aanroep van drizzle-kit, of de bestaande tag als die er al is. Undefined als er niets te genereren was. */
function generateOne(root: string, name: string, customSql: string | null): Omit<GeneratedMigration, "kind"> | undefined {
  const before = journalTags(root);
  const existing = before.find((tag) => tag.endsWith(`_${name}`));
  if (existing !== undefined) return { tag: existing, fresh: false };

  assertNumberingFree(root);
  const args = customSql === null ? ["generate", `--name=${name}`] : ["generate", "--custom", `--name=${name}`];
  const result = runDrizzleKit(root, args);
  if (!result.ok) throw new DrizzleError(`drizzle-kit generate --name=${name} mislukte:\n${result.output}`);

  const added = journalTags(root).filter((tag) => !before.includes(tag));
  if (added.length > 1) throw new DrizzleError(`drizzle-kit maakte ${added.length} migraties voor ${name}; verwacht hoogstens één: ${added.join(", ")}`);
  const tag = added[0];
  if (tag === undefined) return undefined;

  if (customSql !== null) {
    writeText(join(root, MIGRATIONS_DIR, `${tag}.sql`), customSql.endsWith("\n") ? customSql : `${customSql}\n`);
  }
  return { tag, fresh: true };
}

/** Puur: de terugweg van een latere schemaversie voor een bestaande terugweg. Staat ze er al in, dan verandert er niets. */
export function withDownInFront(existing: string, later: string): string {
  const block = later.trim();
  if (block === "" || existing.includes(block)) return existing;
  return `${block}\n\n${existing}`;
}

/** De terugweg van een schemaversie die in een eerdere migratie is opgegaan, vooraan in de terugweg van die migratie. */
function prependDown(root: string, sourceRoot: string, tag: string, downSource: string): void {
  const target = join(root, MIGRATIONS_DIR, "down", `${tag}.sql`);
  const source = join(sourceRoot, downSource);
  if (!existsSync(source)) throw new DrizzleError(`De terugweg ${downSource} ontbreekt in het template.`);
  if (!existsSync(target)) throw new DrizzleError(`De terugweg van ${tag} ontbreekt; daar hoort die van ${downSource} voor te komen.`);
  const existing = readText(target);
  const combined = withDownInFront(existing, readText(source));
  if (combined !== existing) writeText(target, combined);
}

function ensureDown(root: string, sourceRoot: string, tag: string, downSource: string): void {
  const target = join(root, MIGRATIONS_DIR, "down", `${tag}.sql`);
  if (existsSync(target)) return;
  const source = join(sourceRoot, downSource);
  if (!existsSync(source)) throw new DrizzleError(`De terugweg ${downSource} ontbreekt in het template.`);
  writeText(target, readText(source));
}

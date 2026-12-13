/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
/**
 * De regels over migraties die zonder database en zonder git te toetsen zijn, als pure functies.
 *
 * Gedeeld door `pnpm check:migrations`, `pnpm check:drift` en `pnpm db:generate`. Het zijn gewone
 * `.mjs`-bestanden, zodat de controles ook draaien op een machine waar `tsx` nog niet staat.
 */

/**
 * Regel 5: welke nieuwe enumwaarden gebruikt een migratie in hetzelfde bestand?
 *
 * Een waarde die elders in het bestand alleen wordt **gedefinieerd** (dezelfde tekst in een tweede
 * enum, of in een `CREATE TYPE`) is geen gebruik: het zijn twee typen die toevallig hetzelfde woord
 * kennen. `BEFORE` en `AFTER` blijven wel meetellen.
 *
 * @param {string} sql
 * @returns {string[]} de waarden, elk één keer
 */
export function enumValuesUsedTooSoon(sql) {
  const added = [...sql.matchAll(/ADD\s+VALUE\s+(?:IF\s+NOT\s+EXISTS\s+)?'([^']+)'/gi)].map((match) => match[1]);
  if (added.length === 0) return [];
  const rest = sql
    .replace(/ADD\s+VALUE\s+(?:IF\s+NOT\s+EXISTS\s+)?'[^']+'/gi, "ADD VALUE")
    .replace(/CREATE\s+TYPE\s+[^;]*?\bAS\s+ENUM\s*\([^)]*\)/gi, "CREATE TYPE");
  return [...new Set(added)].filter((value) => rest.includes(`'${value}'`));
}

/**
 * Regel 7: welke nieuwe migraties hebben een ouder tijdstempel dan een migratie die ervoor staat?
 *
 * De migratieloop past toe wat nieuwer is dan de laatst toegepaste migratie (`when` in het journal,
 * `created_at` in de database). Twee branches die elk een migratie maken, leveren na de merge een
 * journal op waarin de onderste regel het oudste tijdstempel kan hebben: op een database waar de
 * andere al staat, wordt hij dan stil overgeslagen. De regel kijkt alleen naar wat nog niet op de
 * hoofdbranch staat: daar is het tijdstempel nog te wijzigen zonder dat een database het merkt.
 *
 * @param {readonly { tag: string, when: number }[]} entries de regels van het journal, in volgorde
 * @param {ReadonlySet<string>} settled de tags die al op de hoofdbranch staan
 * @returns {{ tag: string, when: number, after: string, afterWhen: number }[]}
 */
export function timestampsOutOfOrder(entries, settled) {
  const found = [];
  let latest;
  for (const entry of entries) {
    if (latest !== undefined && entry.when <= latest.when && !settled.has(entry.tag)) {
      found.push({ tag: entry.tag, when: entry.when, after: latest.tag, afterWhen: latest.when });
    }
    if (latest === undefined || entry.when > latest.when) latest = entry;
  }
  return found;
}

/**
 * Regel 8: botst het nummer van de volgende migratie met wat er al staat?
 *
 * drizzle-kit nummert niet naar de hoogste bestandsnaam maar naar het journal: de `idx` van de
 * laatste regel plus één. Loopt de nummering van de bestanden daarop voor (migraties samengevoegd,
 * een regel uit het journal gehaald, met de hand hernummerd), dan krijgt de nieuwe migratie een
 * nummer dat al bestaat en overschrijft drizzle-kit `meta/<nummer>_snapshot.json`. Dezelfde regel
 * als `numberingCollision` in `template/lib/drizzle.ts`, die het voor `pnpm template:apply` doet.
 *
 * @param {readonly { idx?: number }[]} entries de regels van het journal, in volgorde
 * @param {readonly string[]} files bestandsnamen uit de map met migraties, uit `down/` en uit `meta/`
 * @returns {{ next: number, highest: number, taken: string[] } | undefined}
 */
export function numberingCollision(entries, files) {
  const last = entries[entries.length - 1];
  const next = last === undefined ? 0 : typeof last.idx === "number" ? last.idx + 1 : entries.length;
  const taken = files.flatMap((file) => {
    const match = /^(\d{4,})_/.exec(file.slice(file.lastIndexOf("/") + 1));
    return match === null || Number(match[1]) < next ? [] : [{ file, number: Number(match[1]) }];
  });
  if (taken.length === 0) return undefined;
  return { next, highest: Math.max(...taken.map((one) => one.number)), taken: taken.map((one) => one.file).sort() };
}

const pad = (value) => String(value).padStart(4, "0");

/**
 * De melding bij regel 8, of undefined als het volgende nummer vrij is.
 *
 * @param {readonly { idx?: number }[]} entries
 * @param {readonly string[]} files
 * @returns {string | undefined}
 */
export function numberingProblem(entries, files) {
  const collision = numberingCollision(entries, files);
  if (collision === undefined) return undefined;
  const examples = collision.taken.slice(0, 3).join(", ");
  return [
    `De nummering van de migraties loopt voor op het journal: drizzle-kit zou de volgende migratie ${pad(collision.next)} noemen, maar ${collision.taken.length === 1 ? "dat nummer bestaat" : "nummers vanaf daar bestaan"} al (${examples}${collision.taken.length > 3 ? ", ..." : ""}).`,
    `Hij zou meta/${pad(collision.next)}_snapshot.json overschrijven. Zet in lib/db/migrations/meta/_journal.json de "idx" van de laatste regel op ${collision.highest} en commit dat: de volgende migratie heet dan ${pad(collision.highest + 1)}.`,
  ].join(" ");
}

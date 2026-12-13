/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
/**
 * `pnpm check:scan`: is de verplichte beveiligingsscan gedaan (besluit D38, handleiding 30)? Leest het
 * blok "Beveiligingsscans" in `docs/veiligheid.md`. Exitcode 1 als de tool live is en de scan van de
 * hele repo ontbreekt of ouder is dan 90 dagen, of als het blok ontbreekt; vóór de livegang alleen een
 * waarschuwing. Ontbreekt de analyse van het aanvalsoppervlak, dan staat dat erbij als raad; de
 * exitcode verandert daar niet van. Draait in `pnpm check:all` en in de rooktest van productie.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { evaluateScans } from "../lib/domain/security-scan";
import { PROJECT } from "../lib/project/config.generated";
import { runScript } from "./lib/run";

const LABEL = { ok: "goed", "due-soon": "bijna", warning: "let op", fail: "FOUT" } as const;

runScript(async () => {
  const path = join(process.cwd(), "docs", "veiligheid.md");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: PROJECT.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const verdict = evaluateScans(existsSync(path) ? readFileSync(path, "utf8") : undefined, today);
  console.log(`Beveiligingsscan: ${LABEL[verdict.state]}. ${verdict.message}`);
  console.log(verdict.liveSince === null ? "Live: nog niet (docs/veiligheid.md, Live sinds)." : `Live sinds ${verdict.liveSince}.`);
  if (verdict.advice !== null) console.log(`Let op: ${verdict.advice}`);
  if (verdict.state === "fail") process.exitCode = 1;
  await Promise.resolve();
});

/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
/**
 * De verplichte beveiligingsscan (besluit D38). In `docs/veiligheid.md` staat een blok
 * "Beveiligingsscans" met de datum waarop de tool live ging en een rij per scan. Een scan van de hele
 * repo met claude-security hoort vóór de eerste echte gebruiker en daarna elke 90 dagen; een scan van
 * een branch of de audit van Cloudflare telt mee in het logboek, maar vervangt die niet.
 *
 * Wat het oordeel betekent: `fail` alleen als de tool live is en de scan ontbreekt of verlopen is, of
 * als het blok er niet staat. Vóór de livegang is het een waarschuwing.
 *
 * De analyse van het aanvalsoppervlak (`attack-surface`) hoort één keer vóór de livegang. Ontbreekt
 * hij, dan zegt het oordeel dat erbij (`advice`), maar het wordt er niet rood van: het is een tweede
 * blik naast de scan, geen vervanging.
 */

export const SCAN_HEADING = "## Beveiligingsscans";
export const CADENCE_DAYS = 90;
/** Zo lang van tevoren meldt het oordeel dat de volgende scan eraan komt. */
export const NOTICE_DAYS = 14;
export const SCAN_KINDS = ["repo", "branch", "attack-surface", "cloudflare"] as const;
export type ScanKind = (typeof SCAN_KINDS)[number];

export interface ScanRow {
  readonly date: string;
  readonly commit: string;
  readonly kind: ScanKind;
  readonly findings: string;
  readonly decision: string;
}

export interface ScanLog {
  readonly found: boolean;
  /** De datum waarop de tool live ging, of null als dat nog niet zo is. */
  readonly liveSince: string | null;
  readonly rows: readonly ScanRow[];
}

export type ScanState = "ok" | "due-soon" | "warning" | "fail";

export interface ScanVerdict {
  readonly state: ScanState;
  readonly liveSince: string | null;
  readonly lastRepoScan: ScanRow | undefined;
  readonly dueOn: string | null;
  readonly message: string;
  /** Een raad die het oordeel niet verandert, of null. Nu alleen: de analyse van het aanvalsoppervlak ontbreekt. */
  readonly advice: string | null;
}

export const ATTACK_SURFACE_ADVICE =
  "Er is geen analyse van het aanvalsoppervlak vastgelegd (soort attack-surface). Die hoort één keer vóór de eerste echte gebruiker: /claude-security:attack-surface-analysis (handleiding 30). Dit is een raad en geen fout.";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/** Een datum als jjjj-mm-dd plus een aantal dagen, op de kalender en niet op de klok. */
export function addDays(date: string, days: number): string {
  const time = Date.parse(`${date}T00:00:00Z`) + days * 86_400_000;
  return new Date(time).toISOString().slice(0, 10);
}

function isKind(value: string): value is ScanKind {
  return (SCAN_KINDS as readonly string[]).includes(value);
}

function cellsOf(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim().replace(/`/g, ""));
}

export function parseScanLog(text: string): ScanLog {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((line) => line.trim() === SCAN_HEADING);
  if (start === -1) return { found: false, liveSince: null, rows: [] };
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^## /.test(lines[index] ?? "")) {
      end = index;
      break;
    }
  }
  const section = lines.slice(start + 1, end);
  const live = section.map((line) => /^Live sinds:\s*(.+?)\s*$/i.exec(line.trim())?.[1]).find((value) => value !== undefined) ?? "";
  const rows = section
    .filter((line) => line.trim().startsWith("|"))
    .map(cellsOf)
    .filter((cells) => isDate(cells[0] ?? "") && isKind(cells[2] ?? ""))
    .map((cells) => ({ date: cells[0] ?? "", commit: cells[1] ?? "", kind: (cells[2] ?? "repo") as ScanKind, findings: cells[3] ?? "", decision: cells[4] ?? "" }));
  return { found: true, liveSince: isDate(live) ? live : null, rows };
}

/**
 * @param text de inhoud van `docs/veiligheid.md`, of undefined als het bestand er niet is
 * @param today vandaag als jjjj-mm-dd, in de tijdzone van het project
 */
export function evaluateScans(text: string | undefined, today: string): ScanVerdict {
  const verdict = (state: ScanState, message: string, rest: Partial<ScanVerdict> = {}): ScanVerdict => ({
    state,
    liveSince: null,
    lastRepoScan: undefined,
    dueOn: null,
    message,
    advice: null,
    ...rest,
  });
  if (text === undefined) return verdict("fail", "docs/veiligheid.md ontbreekt; zonder die lijst is niet te zien of er een beveiligingsscan was.");
  const log = parseScanLog(text);
  if (!log.found) {
    return verdict("fail", `In docs/veiligheid.md ontbreekt het blok "${SCAN_HEADING.slice(3)}". Neem het over uit handleiding 30 en vul in wanneer de tool live ging.`);
  }
  const liveSince = log.liveSince !== null && log.liveSince <= today ? log.liveSince : null;
  const advice = log.rows.some((row) => row.kind === "attack-surface" && row.date <= today) ? null : ATTACK_SURFACE_ADVICE;
  const repoScans = log.rows.filter((row) => row.kind === "repo" && row.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const last = repoScans[repoScans.length - 1];
  if (last === undefined) {
    return liveSince === null
      ? verdict("warning", "Nog geen scan van de hele repo vastgelegd. Die hoort vóór de eerste echte gebruiker (handleiding 30).", { advice })
      : verdict("fail", `De tool is live sinds ${liveSince}, maar er is geen scan van de hele repo vastgelegd. Draai /claude-security en leg de scan vast (handleiding 30).`, { liveSince, advice });
  }
  const dueOn = addDays(last.date, CADENCE_DAYS);
  const rest = { liveSince, lastRepoScan: last, dueOn, advice };
  if (today > dueOn) {
    const message = `De laatste scan van de hele repo was op ${last.date}; de volgende had uiterlijk ${dueOn} gemoeten (elke ${CADENCE_DAYS} dagen).`;
    return liveSince === null ? verdict("warning", message, rest) : verdict("fail", message, rest);
  }
  if (today >= addDays(dueOn, -NOTICE_DAYS)) return verdict("due-soon", `Laatste scan van de hele repo op ${last.date}; de volgende uiterlijk ${dueOn}.`, rest);
  return verdict("ok", `Laatste scan van de hele repo op ${last.date}; de volgende uiterlijk ${dueOn}.`, rest);
}

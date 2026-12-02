/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
/**
 * De administratie van overgenomen bestanden: `docs/terugmeldingen.md`, een seed van het project.
 * `pnpm template:adopt` zet er per overgenomen bestand een rij met de reden bij; de app voor
 * kennisdeling neemt het bestand mee (besluit D37). De tekst eromheen is van het project; een project
 * van vóór 1.15.0 heeft er nog de delen "Nooit in een terugmelding" en "Verstuurd" in, en die blijven
 * staan.
 */
import { join } from "node:path";
import { fileExists, readText, writeText } from "./files";
import { hashText, readLock, writeLock } from "./lock";
import { loadManifest } from "./manifest";

export const LOG_FILE = "docs/terugmeldingen.md";

const ADOPTED_HEADING = "## Overgenomen bestanden";
const ADOPTED_TABLE = ["| Pad | Datum | Reden |", "|---|---|---|"];

export interface AdoptedReason {
  readonly path: string;
  readonly date: string;
  readonly reason: string;
}

/** De lege administratie, precies zoals de seed `docs/terugmeldingen.md` hem klaarzet. */
export function emptyLogText(): string {
  return [
    "# Terugmeldingen naar het template",
    "",
    "Welke bestanden van het template dit project heeft overgenomen, en waarom. Een overgenomen bestand",
    "is het duidelijkste teken dat het template iets mist; de app voor kennisdeling neemt dit bestand",
    "mee. De werkwijze staat in `docs/handleiding/12-terugmelden.md`.",
    "",
    ADOPTED_HEADING,
    "",
    '`pnpm template:adopt <pad> --reason "..."` zet hier een regel bij.',
    "",
    ...ADOPTED_TABLE,
    "",
  ].join("\n");
}

interface Range {
  readonly start: number;
  readonly end: number;
}

function sectionRange(lines: readonly string[], heading: string): Range | undefined {
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start === -1) return undefined;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^## /.test(lines[index] ?? "")) return { start, end: index };
  }
  return { start, end: lines.length };
}

function isTableLine(line: string): boolean {
  return line.trim().startsWith("|");
}

function isSeparator(line: string): boolean {
  return /^\|[\s:|-]+\|$/.test(line.trim());
}

function cellsOf(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

export function parseAdopted(text: string): AdoptedReason[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const range = sectionRange(lines, ADOPTED_HEADING);
  if (range === undefined) return [];
  const rows = lines.slice(range.start + 1, range.end).filter((line) => isTableLine(line) && !isSeparator(line));
  return rows
    .slice(1)
    .map(cellsOf)
    .filter((cells) => (cells[0] ?? "") !== "")
    .map((cells) => ({ path: (cells[0] ?? "").replace(/`/g, ""), date: cells[1] ?? "", reason: cells[2] ?? "" }));
}

/** Een cel zonder pijpteken en zonder regeleinde, want beide breken de tabel. */
function cell(text: string): string {
  return text.replace(/\r?\n/g, " ").replace(/\|/g, "/").trim();
}

export function withAdopted(text: string, entry: AdoptedReason): string {
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const line = `| ${[`\`${entry.path}\``, entry.date, entry.reason].map(cell).join(" | ")} |`;
  const range = sectionRange(lines, ADOPTED_HEADING);

  if (range === undefined) {
    while (lines.length > 0 && (lines[lines.length - 1] ?? "") === "") lines.pop();
    lines.push("", ADOPTED_HEADING, "", ...ADOPTED_TABLE, line, "");
    return lines.join(newline);
  }

  let lastTableLine = -1;
  for (let index = range.start + 1; index < range.end; index += 1) {
    if (isTableLine(lines[index] ?? "")) lastTableLine = index;
  }
  if (lastTableLine === -1) {
    let insertAt = range.end;
    while (insertAt > range.start + 1 && (lines[insertAt - 1] ?? "") === "") insertAt -= 1;
    lines.splice(insertAt, 0, "", ...ADOPTED_TABLE, line);
  } else {
    lines.splice(lastTableLine + 1, 0, line);
  }
  return lines.join(newline);
}

export function readLogText(root: string): string {
  const path = join(root, LOG_FILE);
  return fileExists(path) ? readText(path) : emptyLogText();
}

/**
 * Schrijft de administratie en zet de seed in de lock zoals `apply` dat na een wijziging door het
 * project zou doen: de nieuwe hash, en vanaf de eerste wijziging van het project. Anders verandert
 * de eerstvolgende apply of update de lock, en lijkt een update die niets deed toch iets te doen.
 */
export function writeLogFile(root: string, text: string): void {
  const path = join(root, LOG_FILE);
  writeText(path, text);
  const lock = readLock(root);
  const entry = lock?.files[LOG_FILE];
  if (lock === undefined || entry === undefined || entry.class !== "seed") return;
  const hash = hashText(readText(path));
  const next = entry.seeded ? { ...entry, hash } : { ...entry, hash, seeded: true, seededIn: entry.seededIn ?? loadManifest(root).version, shippedHash: null };
  writeLock(root, { ...lock, files: { ...lock.files, [LOG_FILE]: next } });
}

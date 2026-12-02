/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
/**
 * Wat de app voor kennisdeling uit dit project zou ophalen, uit de bestanden die git volgt. De app
 * leest de laatste commit op de hoofdbranch van GitHub; dit leest de werkkopie, zodat je ziet wat er
 * na je volgende push meegaat.
 */
import { statSync } from "node:fs";
import { join } from "node:path";
import { fileExists, readBytes } from "../files";
import { runGit } from "../git";
import { LOCK_FILE, readLock } from "../lock";
import { MAX_FILE_BYTES, selectFiles, type Origin, type SkippedFile } from "./rules";
import { findSecrets, redact } from "./scan";

export interface SharedFile {
  readonly path: string;
  readonly origin: Origin;
}

export interface RedactedFile {
  readonly path: string;
  readonly email: number;
  readonly phone: number;
  readonly iban: number;
}

export interface Preview {
  readonly shared: readonly SharedFile[];
  readonly skipped: readonly SkippedFile[];
  readonly secrets: readonly SkippedFile[];
  readonly counts: { readonly sharingignore: number; readonly private: number };
  readonly redactions: readonly RedactedFile[];
}

export class SharingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SharingError";
  }
}

/** De bestanden die git volgt, met de inhoud uit de werkkopie. */
function trackedFiles(root: string): { files: Map<string, Uint8Array>; oversized: string[] } {
  const listing = runGit(["ls-files", "-z"], root);
  if (listing.status !== 0) throw new SharingError("Dit is geen git-repo. De app leest wat in git staat; zonder git is er niets te tonen.");
  const files = new Map<string, Uint8Array>();
  const oversized: string[] = [];
  for (const path of listing.stdout.split("\0").filter((entry) => entry !== "")) {
    const full = join(root, path);
    if (!fileExists(full)) continue;
    if (statSync(full).size > MAX_FILE_BYTES) oversized.push(path);
    else files.set(path, readBytes(full));
  }
  return { files, oversized };
}

export function sharingPreview(root: string): Preview {
  const lock = readLock(root);
  if (lock === undefined) throw new SharingError(`${LOCK_FILE} ontbreekt; draai eerst pnpm template:apply.`);
  const { files, oversized } = trackedFiles(root);
  const selection = selectFiles(files, lock, oversized);
  const shared: SharedFile[] = [];
  const secrets: SkippedFile[] = [];
  const redactions: RedactedFile[] = [];
  for (const file of selection.selected) {
    const found = findSecrets(file.text);
    if (found.length > 0) {
      secrets.push({ path: file.path, why: `lijkt een geheim te bevatten (${found.map((item) => `${item.kind}, regel ${item.line}`).join("; ")})` });
      continue;
    }
    const { counts } = redact(file.text);
    if (counts.email + counts.phone + counts.iban > 0) redactions.push({ path: file.path, ...counts });
    shared.push({ path: file.path, origin: file.origin });
  }
  return { shared, skipped: selection.skipped, secrets, counts: selection.counts, redactions };
}

/** De map van een bestand voor het overzicht: twee niveaus diep, drie onder `app/`. */
export function folderOf(path: string): string {
  const parts = path.split("/");
  if (parts.length === 1) return "(wortel)";
  const folders = parts.slice(0, -1);
  return `${folders.slice(0, folders[0] === "app" ? 3 : 2).join("/")}/`;
}

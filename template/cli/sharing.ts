/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
/**
 * `pnpm template:sharing [--all]`: wat de app voor kennisdeling uit dit project ophaalt, en wat niet
 * (besluit D37, handleiding 12). Stuurt niets weg: de app haalt op, deze opdracht laat het zien.
 *
 * Exitcode 1 als een bestand in git een geheim lijkt te bevatten: dat gaat niet mee, maar het staat
 * wel in je repo, en dan hoort het eruit en hoort de sleutel ingetrokken.
 */
import { loadManifest } from "../lib/manifest";
import { folderOf, sharingPreview, SharingError, type Preview } from "../lib/sharing/preview";
import { IGNORE_FILE } from "../lib/sharing/rules";

const USAGE = "Gebruik: pnpm template:sharing [--all]";

function files(count: number): string {
  return `${count} ${count === 1 ? "bestand" : "bestanden"}`;
}

function describeShared(preview: Preview, all: boolean): string[] {
  const own = preview.shared.filter((file) => file.origin === "own").length;
  const seeds = preview.shared.filter((file) => file.origin === "seed").length;
  const changed = preview.shared.filter((file) => file.origin === "template-changed").length;
  const lines = [`  ${files(preview.shared.length)}: ${own} eigen, ${seeds} ingevulde seeds, ${changed} aangepast van het template`];
  if (all) {
    for (const file of preview.shared) lines.push(`    ${file.path}`);
    return lines;
  }
  const folders = new Map<string, number>();
  for (const file of preview.shared) folders.set(folderOf(file.path), (folders.get(folderOf(file.path)) ?? 0) + 1);
  for (const [folder, count] of [...folders.entries()].sort(([a], [b]) => a.localeCompare(b))) lines.push(`    ${folder.padEnd(36)} ${count}`);
  if (preview.shared.length > 0) lines.push("  (pnpm template:sharing --all noemt elk bestand)");
  return lines;
}

function describeNotShared(preview: Preview): string[] {
  const redacted = preview.redactions.reduce((sum, file) => sum + file.email + file.phone + file.iban, 0);
  return [
    ...(preview.counts.sharingignore > 0 ? [`  ${files(preview.counts.sharingignore)} via ${IGNORE_FILE}`] : []),
    ...(preview.counts.private > 0 ? [`  ${files(preview.counts.private)} in docs/bronnen/`] : []),
    ...preview.skipped.map((file) => `  ${file.path}: ${file.why}`),
    ...preview.secrets.map((file) => `  ${file.path}: ${file.why}`),
    ...(redacted > 0 ? [`  ${redacted} keer een e-mailadres, telefoonnummer of IBAN vervangen door [verwijderd], in ${files(preview.redactions.length)}`] : []),
  ];
}

export function runSharing(root: string, args: readonly string[]): number {
  const unknown = args.filter((argument) => argument !== "--all");
  if (unknown.length > 0) {
    console.error(`Onbekende optie: ${unknown.join(", ")}. ${USAGE}`);
    return 1;
  }

  let preview: Preview;
  try {
    preview = sharingPreview(root);
  } catch (error) {
    if (error instanceof SharingError) {
      console.error(error.message);
      return 1;
    }
    throw error;
  }

  console.log("Wat de app voor kennisdeling uit dit project ophaalt, zoals het nu in git staat:\n");
  console.log(describeShared(preview, args.includes("--all")).join("\n"));
  const notShared = describeNotShared(preview);
  if (notShared.length > 0) console.log(`\nNiet mee:\n${notShared.join("\n")}`);

  const app = loadManifest(root).sharingApp;
  console.log("");
  console.log(app === null ? "De app is voor dit template nog niet ingericht." : `De app haalt dit elke nacht op zodra hij op je repo staat: ${app}`);
  console.log(`Iets dat niet mee mag, zoals code van een klant: zet het pad in ${IGNORE_FILE} (handleiding 12).`);

  if (preview.secrets.length > 0) {
    console.error("\nEen bestand in git lijkt een geheim te bevatten. Het gaat niet mee met de app, maar het staat wel in je repo:");
    console.error("haal het weg, zet het in .env.local, en trek de sleutel in bij de dienst die hem uitgaf. Hij staat ook in je git-geschiedenis.");
    return 1;
  }
  return 0;
}

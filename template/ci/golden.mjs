/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
/**
 * De gouden test van het template: maak een vers project uit deze werkkopie, pas een
 * voorbeeldconfiguratie toe en bewijs dat alles bouwt en dat apply idempotent is.
 *
 *   node template/ci/golden.mjs voorbeeld        één configuratie uit examples/
 *   node template/ci/golden.mjs --keep minimaal  laat de map staan om erin te kijken
 *
 * Het pad van de tijdelijke map bevat met opzet een spatie en een &: dat is de vorm die op Windows
 * geneste pnpm-scripts brak, en de tooling hoort er niets van te merken.
 *
 * Stappen: kopie van de werkkopie (zonder node_modules en .next), de voorbeeldconfig over
 * project.config.json, git init en commit, pnpm install, template:apply --strict, de batterij
 * zonder database (typecheck, lint, test, check:migrations, check:drift, check:contrast,
 * template:verify, check:scan, build, en check:public tegen die build), een tweede apply en template:generate die
 * niets mogen veranderen, en het kennisdelen (besluit D37): template:sharing en de CI van het template
 * die uit het project verdwijnt.
 */

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, relative, sep } from "node:path";

/** Wat niet mee kopieert: afhankelijkheden, bouwuitvoer, git, en elk .env-bestand behalve het sjabloon, zodat de run gegarandeerd zonder database en zonder geheimen is. */
const SKIPPED = new Set(["node_modules", ".next", ".git", ".vercel", ".template-backup", "coverage", "playwright-report", "test-results"]);
function excluded(source, path) {
  const rel = relative(source, path).split(sep).join("/");
  if (rel === "") return false;
  /* De werkbomen van Claude Code zijn volledige kopieën van de repo, van een andere branch. */
  if (rel === ".claude/worktrees" || rel.startsWith(".claude/worktrees/")) return true;
  const parts = rel.split("/");
  if (parts.some((part) => SKIPPED.has(part))) return true;
  const name = parts[parts.length - 1] ?? "";
  return name.startsWith(".env") && name !== ".env.example";
}

const args = process.argv.slice(2);
const keep = args.includes("--keep");
const example = args.find((arg) => !arg.startsWith("--")) ?? "default";
const source = process.cwd();

const base = mkdtempSync(join(tmpdir(), "bb foundation & golden-"));
const root = join(base, "project");

/**
 * pnpm zonder shell. Op Windows is `pnpm` een .cmd-shim die cmd.exe nodig heeft, en de shim van
 * een globale npm-installatie breekt op een & in het gebruikerspad (precies de les die dit script
 * bewaakt). Daarom zoeken we het JavaScript-startpunt van pnpm en draaien dat met deze node:
 * onder pnpm zelf staat het in npm_execpath, anders staat het naast de shim op het PATH.
 */
function pnpmLauncher() {
  const exec = process.env.npm_execpath;
  if (exec !== undefined && exec !== "") return /\.[cm]?js$/.test(exec) ? [process.execPath, exec] : [exec];
  for (const dir of (process.env.PATH ?? "").split(delimiter).filter((entry) => entry !== "")) {
    for (const candidate of [
      join(dir, "node_modules", "pnpm", "bin", "pnpm.cjs"), // npm global prefix op Windows
      join(dir, "..", "pnpm", "bin", "pnpm.cjs"), // een node_modules/.bin, zoals pnpm/action-setup
      join(dir, "..", "lib", "node_modules", "pnpm", "bin", "pnpm.cjs"), // npm global prefix op Linux en macOS
    ]) {
      if (existsSync(candidate)) return [process.execPath, candidate];
    }
  }
  return ["pnpm"];
}
const PNPM = pnpmLauncher();

function run(command, commandArgs) {
  const started = Date.now();
  const [executable, ...prefix] = command === "pnpm" ? PNPM : [command];
  /* Geen injectie: elke aanroep in dit bestand geeft een vaste naam (git of pnpm), met een lijst argumenten en zonder shell. */
  // nosemgrep: javascript.lang.security.detect-child-process.detect-child-process
  const result = spawnSync(executable, [...prefix, ...commandArgs], { cwd: root, stdio: "inherit", shell: false });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  if (result.error !== undefined || result.status !== 0) {
    console.error(`\nGouden test gestopt bij: ${command} ${commandArgs.join(" ")} (${seconds} s)${result.error === undefined ? "" : `: ${result.error.message}`}`);
    console.error(`De map staat nog: ${root}`);
    process.exit(result.status ?? 1);
  }
  console.log(`  klaar in ${seconds} s: ${command} ${commandArgs.join(" ")}`);
}

/** pnpm met de uitvoer als tekst, voor een stap die moet weigeren of een vaste zin moet zeggen. */
function capture(commandArgs) {
  const [executable, ...prefix] = PNPM;
  const result = spawnSync(executable, [...prefix, ...commandArgs], { cwd: root, encoding: "utf8", shell: false });
  return { status: result.status ?? 1, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

function expectThat(condition, message, output) {
  if (condition) return;
  console.error(`\nGouden test gestopt: ${message}\n${output}`);
  console.error(`De map staat nog: ${root}`);
  process.exit(1);
}

/**
 * Kennis delen (besluit D37) in een echt project: de CI van het template is na apply weg, en
 * template:sharing laat zien wat de app zou ophalen, zonder iets te versturen. Op de standaardconfig
 * (de repo van het template zelf) blijft die CI staan.
 */
function sharing() {
  const templateCi = join(root, ".github", "workflows", "template-ci.yml");
  if (example === "default") {
    expectThat(existsSync(templateCi), "op de standaardconfig hoort de CI van het template te blijven staan", "");
    console.log("  op de standaardconfig blijft de CI van het template staan, zoals in de templaterepo");
    return;
  }
  expectThat(!existsSync(templateCi), "apply had de CI van het template uit het project moeten halen", "");
  const fresh = capture(["template:sharing"]);
  expectThat(fresh.status === 0 && fresh.output.includes("Wat de app voor kennisdeling"), "template:sharing faalde in een vers project", fresh.output);

  mkdirSync(join(root, "lib", "klant"), { recursive: true });
  writeFileSync(join(root, "lib", "klant", "api.ts"), "export const api = 1;\n");
  writeFileSync(join(root, "lib", "golden-orders.ts"), "export const orders: string[] = [];\n");
  writeFileSync(join(root, ".sharingignore"), `${readFileSync(join(root, ".sharingignore"), "utf8")}lib/klant/\n`);
  /* In stukken, zodat de scans van deze repo het script zelf niet aanwijzen. */
  writeFileSync(join(root, "lib", "golden-key.ts"), `export const key = "${["sk-ant-", "api03-", "x".repeat(24)].join("")}";\n`);
  run("git", ["add", "-A"]);
  const shown = capture(["template:sharing", "--all"]);
  expectThat(
    shown.status === 1 && shown.output.includes("lib/golden-orders.ts") && shown.output.includes("1 bestand via .sharingignore") && shown.output.includes("lib/golden-key.ts: lijkt een geheim"),
    "template:sharing toonde niet de eigen code, de uitgesloten map en het geheim",
    shown.output,
  );
  const old = capture(["template:report-back", "--send"]);
  expectThat(old.output.includes("via de app voor kennisdeling"), "template:report-back verwees niet naar de app", old.output);
  console.log("  de CI van het template is weg, template:sharing toont eigen code, de uitgesloten map en het geheim, report-back verwijst naar de app");
}

/**
 * Een echt project heeft eigen inhoud in de bestanden die van het project zijn: een besluit in de
 * SPEC, een les, een punt onder Voor het template. Een test van het template die zo'n bestand uit de
 * werkmap leest in plaats van een eigen nagemaakte versie, rekent die inhoud mee en is dan in elk
 * echt project rood, maar in een vers project groen (L-WERK-21, v1.14.3). Daarom draait pnpm test
 * hier met die inhoud erin. Daarna gaat alles terug, zodat de stappen hierna een vers project zien.
 * Niet op de standaardconfig: dat project is de repo van het template zelf, en daar moet de SPEC
 * gelijk zijn aan de seed (self.test.ts).
 */
const PROJECT_CONTENT = {
  "docs/SPEC.md": (text) => {
    const lines = text.split("\n");
    const last = lines.findLastIndex((line) => /^\|\s*D\d+\s*\|/.test(line));
    if (last === -1) return text;
    lines.splice(last + 1, 0, "| D99 | **Een eigen besluit van het project, alleen voor de gouden test.** | Zodat een test die de SPEC van het project leest, hier opvalt. |");
    return lines.join("\n");
  },
  "docs/lessen-project.md": (text) => `${text}\n## P-99 Een eigen les van het project\n\n**Symptoom.** Alleen voor de gouden test.\n\n**Oorzaak.** Geen.\n\n**Regel.** Geen.\n\n**Afgedwongen door.** Niets.\n`,
  "RELEASE-NOTES.md": (text) => `${text}\n### Voor het template\n\n- Een eigen punt van het project, alleen voor de gouden test.\n`,
};

/**
 * Een vers project is niet waar het misgaat. Een project dat een tijd leeft, heeft bestanden van
 * het template overgenomen (`template:adopt`) en heeft een map `.claude/worktrees/` met volledige
 * kopieën van zichzelf op een andere branch. Met allebei erin hoort de batterij hieronder groen te
 * zijn: de tests van het template accepteren de kop `template-adopted`, generate en apply laten een
 * overgenomen bestand staan (stap 5 bewijst dat met een schone werkmap), en geen enkele controle
 * loopt de werkboom in.
 */
function divergedProject() {
  run("pnpm", ["template:adopt", "components/ui/chip.tsx", "--reason", "gouden test: een eigen variant van een owned bestand"]);
  run("pnpm", ["template:adopt", "app/theme.css", "--reason", "gouden test: een eigen variant van een gegenereerd bestand"]);
  const themePath = join(root, "app", "theme.css");
  writeFileSync(themePath, `${readFileSync(themePath, "utf8")}\n/* gouden test: een eigen regel in een overgenomen gegenereerd bestand */\n`);
  expectThat(readFileSync(join(root, "components", "ui", "chip.tsx"), "utf8").startsWith("/* template-adopted (module core)"), "het overgenomen bestand draagt de kop template-adopted niet", "");

  /* Elk bestand hier zou een controle laten falen als die de werkboom inliep: een falende test, een typefout, any, en een gedachtestreepje. */
  const worktree = join(root, ".claude", "worktrees", "oude-branch");
  mkdirSync(join(worktree, "lib"), { recursive: true });
  writeFileSync(join(worktree, "lib", "kapot.test.ts"), 'import { expect, it } from "vitest";\n\nit("hoort niet te draaien: dit is een kopie van een andere branch", () => {\n  expect(1).toBe(2);\n});\n');
  writeFileSync(join(worktree, "lib", "kapot.ts"), `/* Een regel met een gedachtestreepje ${String.fromCharCode(0x2014)} die de huisregel zou weigeren. */\nexport const aantal: number = "geen getal";\nexport const alles: any = 1;\n`);
  const ignored = spawnSync("git", ["status", "--porcelain", "--", ".claude"], { cwd: root, encoding: "utf8" }).stdout.trim();
  expectThat(ignored === "", "de werkboom van Claude Code staat niet in .gitignore", ignored);
  console.log("  een owned en een gegenereerd bestand overgenomen, en een kapotte werkboom in .claude/worktrees/");
}

function withProjectContent(action) {
  const originals = Object.keys(PROJECT_CONTENT).map((path) => [path, readFileSync(join(root, path), "utf8")]);
  for (const [path, text] of originals) {
    const changed = PROJECT_CONTENT[path](text);
    expectThat(changed !== text, `de eigen inhoud kwam niet in ${path}`, "");
    writeFileSync(join(root, path), changed);
  }
  action();
  for (const [path, text] of originals) writeFileSync(join(root, path), text);
  console.log("  pnpm test draaide met een eigen besluit, een eigen les en een eigen punt voor het template");
}

console.log(`Gouden test met examples/${example}.project.config.json in ${root}\n`);

console.log("1. Een vers project uit de werkkopie");
cpSync(source, root, { recursive: true, filter: (path) => !excluded(source, path) });
/*
 * Precies wat "Use this template" op GitHub oplevert: de hele wortel, inclusief template.lock.json,
 * waarin staat wat het template als neutrale standaard meeleverde. Daarna zet het project zijn eigen
 * configuratie over de standaard, zoals de handleiding zegt.
 */
if (!existsSync(join(root, "template.lock.json"))) {
  console.error("De werkkopie heeft geen template.lock.json; draai eerst pnpm template:apply in de templaterepo.");
  process.exit(1);
}
const config = readFileSync(join(source, "examples", `${example}.project.config.json`), "utf8").replace('"../template/schema/', '"./template/schema/');
writeFileSync(join(root, "project.config.json"), config);
run("git", ["init", "--quiet", "--initial-branch=main"]);
run("git", ["add", "-A"]);
run("git", ["-c", "user.name=golden", "-c", "user.email=golden@voorbeeld.invalid", "commit", "--quiet", "-m", "Vers project uit het template"]);

console.log("\n2. Afhankelijkheden");
run("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"]);

console.log("\n3. Het template toepassen");
run("pnpm", ["template:apply", "--strict", "--allow-dirty"]);

console.log("\n3b. Wat een echt project anders heeft dan een vers: overgenomen bestanden en een werkboom van Claude Code");
divergedProject();

console.log("\n4. De batterij zonder database");
for (const script of ["typecheck", "lint", "test", "check:migrations", "check:drift", "check:contrast", "template:verify", "check:scan", "build", "check:public"]) {
  if (script === "test" && example !== "default") withProjectContent(() => run("pnpm", [script]));
  else run("pnpm", [script]);
}

console.log("\n5. Idempotentie: een tweede apply en generate veranderen niets");
run("git", ["add", "-A"]);
/* --allow-empty: op de standaardconfig verandert apply niets, en dat is geen fout. */
run("git", ["-c", "user.name=golden", "-c", "user.email=golden@voorbeeld.invalid", "commit", "--quiet", "--allow-empty", "-m", "Na apply"]);
run("pnpm", ["template:apply", "--strict"]);
run("pnpm", ["template:generate"]);
const status = spawnSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).stdout.trim();
if (status !== "") {
  console.error("\nDe tweede apply of generate heeft iets veranderd:\n" + status);
  console.error(`De map staat nog: ${root}`);
  process.exit(1);
}

console.log("\n6. Kennis delen: de CI van het template is uit het project, en template:sharing laat zien wat meegaat");
sharing();

console.log(`\nGouden test geslaagd voor examples/${example}.project.config.json.`);
if (keep) console.log(`De map staat nog: ${root}`);
else rmSync(base, { recursive: true, force: true });

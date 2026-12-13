/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
/**
 * De updatetest van het template, zonder git-tags en zonder database: een project op de huidige
 * versie, een "nieuwere versie" als tweede kopie met een hoger versienummer en een gewijzigd owned
 * bestand, en dan `template:update --from` vanuit het project. Bewijst dat een owned bestand wordt
 * bijgewerkt, dat een door het project gewijzigd owned bestand blijft staan, dat de lock en de
 * tooling van het project de nieuwe versie krijgen, dat verify het gewijzigde bestand aanwijst, dat
 * adopt dat oplost, en dat alleen een nieuwe bron in project.config.json apply niet tegenhoudt.
 *
 *   node template/ci/update-test.mjs [--keep]
 *
 * Draait met de tsx van deze werkkopie (TEMPLATE_TSX), dus het project heeft geen node_modules nodig.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";

const keep = process.argv.includes("--keep");
const source = process.cwd();
const tsx = join(source, "node_modules", "tsx", "dist", "cli.mjs");
if (!existsSync(tsx)) {
  console.error("tsx ontbreekt; draai eerst pnpm install.");
  process.exit(1);
}

const base = mkdtempSync(join(tmpdir(), "bb foundation & update-"));
const project = join(base, "project");
const newer = join(base, "newer");

const SKIPPED = new Set(["node_modules", ".next", ".git", ".vercel", ".template-backup", "coverage", "playwright-report", "test-results"]);
function excluded(path) {
  const rel = relative(source, path).split(sep).join("/");
  if (rel === "") return false;
  /* De werkbomen van Claude Code zijn volledige kopieën van de repo, van een andere branch. */
  if (rel === ".claude/worktrees" || rel.startsWith(".claude/worktrees/")) return true;
  const parts = rel.split("/");
  if (parts.some((part) => SKIPPED.has(part))) return true;
  const name = parts[parts.length - 1] ?? "";
  return name.startsWith(".env") && name !== ".env.example";
}

function fail(message) {
  console.error(`\nUpdatetest mislukt: ${message}`);
  console.error(`De mappen staan nog: ${base}`);
  process.exit(1);
}

function tooling(cwd, mainFrom, args) {
  const result = spawnSync(process.execPath, [tsx, join(mainFrom, "template", "cli", "main.ts"), ...args], { cwd, encoding: "utf8", env: { ...process.env, TEMPLATE_TSX: tsx } });
  return { status: result.status ?? 1, output: `${result.stdout}${result.stderr}` };
}

function git(args) {
  const result = spawnSync("git", args, { cwd: project, encoding: "utf8" });
  if (result.status !== 0) fail(`git ${args.join(" ")}: ${result.stderr}`);
}

console.log(`Updatetest in ${base}\n`);

console.log("1. Een project op de huidige versie, en een nieuwere versie van het template");
cpSync(source, project, { recursive: true, filter: (path) => !excluded(path) });
cpSync(source, newer, { recursive: true, filter: (path) => !excluded(path) });
if (!existsSync(join(project, "template.lock.json"))) fail("de werkkopie heeft geen template.lock.json; draai eerst pnpm template:apply");
git(["init", "--quiet", "--initial-branch=main"]);
git(["add", "-A"]);
git(["-c", "user.name=update", "-c", "user.email=update@voorbeeld.invalid", "commit", "--quiet", "-m", "Project op de huidige versie"]);

const manifestPath = join(newer, "template", "manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const current = manifest.version;
const [major, minor, patch] = current.split(".").map(Number);
const next = `${major}.${minor}.${patch + 1}`;
writeFileSync(manifestPath, readFileSync(manifestPath, "utf8").replace(`"version": "${current}"`, `"version": "${next}"`));
const changelogPath = join(newer, "template", "CHANGELOG.md");
writeFileSync(changelogPath, readFileSync(changelogPath, "utf8").replace("## Nog niet uitgebracht", `## v${next} (updatetest)\n\n- De testwijziging van de updatetest.\n\n## Nog niet uitgebracht`));
const MARK_NEW = "/* updatetest: deze regel komt uit de nieuwere versie */";
appendFileSync(join(newer, "lib", "integrations", "http.ts"), `\n${MARK_NEW}\n`);
console.log(`  nieuwere versie: ${current} wordt ${next}, met een wijziging in lib/integrations/http.ts`);

console.log("\n2. Het project wijzigt zelf een owned bestand");
const MARK_LOCAL = "/* updatetest: deze regel is van het project */";
appendFileSync(join(project, "components", "ui", "chip.tsx"), `\n${MARK_LOCAL}\n`);

console.log("\n3. template:update --from de nieuwere versie");
const update = tooling(project, project, ["update", "--from", newer, "--allow-dirty"]);
if (update.status !== 0) fail(`update gaf exitcode ${update.status}:\n${update.output}`);
if (!update.output.includes(`v${next}`)) fail(`de slottekst noemt de nieuwe versie niet:\n${update.output}`);
if (!update.output.includes("OVERGESLAGEN gewijzigd") || !update.output.includes("components/ui/chip.tsx")) fail(`het gewijzigde bestand van het project is niet gemeld als overgeslagen:\n${update.output}`);
console.log("  update geslaagd, met de melding over het gewijzigde bestand");

console.log("\n4. De uitkomst");
if (!readFileSync(join(project, "lib", "integrations", "http.ts"), "utf8").includes(MARK_NEW)) fail("lib/integrations/http.ts is niet bijgewerkt");
if (!readFileSync(join(project, "components", "ui", "chip.tsx"), "utf8").includes(MARK_LOCAL)) fail("components/ui/chip.tsx van het project is overschreven");
const lock = JSON.parse(readFileSync(join(project, "template.lock.json"), "utf8"));
if (lock.version !== next) fail(`de lock zegt ${lock.version} in plaats van ${next}`);
if (JSON.parse(readFileSync(join(project, "template", "manifest.json"), "utf8")).version !== next) fail("de tooling van het project is niet meegekomen met de nieuwe versie");
console.log(`  owned bijgewerkt, eigen wijziging bewaard, lock en tooling op ${next}`);

console.log("\n5. verify wijst het gewijzigde bestand aan, adopt lost het op");
const verifyBefore = tooling(project, project, ["verify"]);
if (verifyBefore.status === 0 || !verifyBefore.output.includes("components/ui/chip.tsx")) fail(`verify had components/ui/chip.tsx moeten noemen:\n${verifyBefore.output}`);
const withoutReason = tooling(project, project, ["adopt", "components/ui/chip.tsx"]);
if (withoutReason.status === 0 || !withoutReason.output.includes("--reason")) fail(`adopt zonder reden had moeten weigeren:\n${withoutReason.output}`);
const adopt = tooling(project, project, ["adopt", "components/ui/chip.tsx", "--reason", "een eigen kleur per status"]);
if (adopt.status !== 0) fail(`adopt mislukte:\n${adopt.output}`);
const verifyAfter = tooling(project, project, ["verify"]);
if (verifyAfter.status !== 0) fail(`verify na adopt is niet schoon:\n${verifyAfter.output}`);
if (!readFileSync(join(project, "components", "ui", "chip.tsx"), "utf8").startsWith("/* template-adopted (module core)")) fail("het overgenomen bestand draagt de kop template-adopted niet");
if (!readFileSync(join(project, "docs", "terugmeldingen.md"), "utf8").includes("| `components/ui/chip.tsx` | ")) fail("de reden staat niet in docs/terugmeldingen.md");
console.log("  verify meldde het, adopt weigerde zonder reden, nam het met reden over, verify is schoon, de reden staat in docs/terugmeldingen.md");

console.log("\n6. Een tweede update verandert niets meer");
git(["add", "-A"]);
git(["-c", "user.name=update", "-c", "user.email=update@voorbeeld.invalid", "commit", "--quiet", "-m", "Na update"]);
const again = tooling(project, project, ["update", "--from", newer]);
if (again.status !== 0) fail(`de tweede update gaf exitcode ${again.status}:\n${again.output}`);
const status = spawnSync("git", ["status", "--porcelain"], { cwd: project, encoding: "utf8" }).stdout.trim();
if (status !== "") fail(`de tweede update liet een diff achter:\n${status}`);
console.log("  idempotent");

console.log("\n6b. Het template verandert een overgenomen bestand: de update meldt het, één keer, en zet de nieuwe versie ernaast");
const MARK_UPSTREAM = "/* updatetest: het template veranderde dit bestand na het overnemen */";
appendFileSync(join(newer, "components", "ui", "chip.tsx"), `\n${MARK_UPSTREAM}\n`);
const upstream = tooling(project, project, ["update", "--from", newer]);
if (upstream.status !== 0) fail(`de update na een wijziging in een overgenomen bestand gaf exitcode ${upstream.status}:\n${upstream.output}`);
if (!upstream.output.includes("OVERGENOMEN, template veranderd") || !upstream.output.includes("components/ui/chip.tsx")) fail(`de update meldde niet dat het template een overgenomen bestand veranderde:\n${upstream.output}`);
const upstreamCopy = join(project, ".template-backup", "upstream", "components", "ui", "chip.tsx");
if (!existsSync(upstreamCopy) || !readFileSync(upstreamCopy, "utf8").includes(MARK_UPSTREAM)) fail("de nieuwe versie van het template staat niet in .template-backup/upstream/");
const adoptedText = readFileSync(join(project, "components", "ui", "chip.tsx"), "utf8");
if (!adoptedText.includes(MARK_LOCAL) || adoptedText.includes(MARK_UPSTREAM)) fail("het overgenomen bestand van het project is aangeraakt");
git(["add", "-A"]);
git(["-c", "user.name=update", "-c", "user.email=update@voorbeeld.invalid", "commit", "--quiet", "-m", "Na de melding"]);
const quiet = tooling(project, project, ["update", "--from", newer]);
if (quiet.status !== 0) fail(`de update na de melding gaf exitcode ${quiet.status}:\n${quiet.output}`);
if (quiet.output.includes("OVERGENOMEN, template veranderd")) fail(`de melding over het overgenomen bestand kwam een tweede keer:\n${quiet.output}`);
const afterQuiet = spawnSync("git", ["status", "--porcelain"], { cwd: project, encoding: "utf8" }).stdout.trim();
if (afterQuiet !== "") fail(`de update na de melding liet een diff achter:\n${afterQuiet}`);
console.log("  gemeld met naam, de nieuwe versie staat in .template-backup/upstream/, het eigen bestand is niet aangeraakt, en de tweede keer is het stil");

console.log("\n6c. Een update die halverwege stopt, zegt in welk bestand en hoe je de werkmap terugzet");
const envExample = join(project, ".env.example");
const envBefore = readFileSync(envExample, "utf8");
if (!envBefore.includes("# <<< template:core")) fail(".env.example heeft geen eindmarker van het blok van core; de test kan hem niet beschadigen");
writeFileSync(envExample, envBefore.replace("# <<< template:core", "# einde van het blok van het template"));
git(["add", "-A"]);
git(["-c", "user.name=update", "-c", "user.email=update@voorbeeld.invalid", "commit", "--quiet", "-m", "Een beschadigde eindmarker"]);
const MARK_LATER = "/* updatetest: een wijziging na de beschadigde marker */";
appendFileSync(join(newer, "components", "ui", "empty-state.tsx"), `\n${MARK_LATER}\n`);
const halfway = tooling(project, project, ["update", "--from", newer]);
if (halfway.status === 0) fail(`de update met een beschadigde eindmarker had moeten stoppen:\n${halfway.output}`);
if (!halfway.output.includes(".env.example: blok core ")) fail(`de fout noemt het bestand niet:\n${halfway.output}`);
if (!halfway.output.includes("git stash --include-untracked")) fail(`de fout zegt niet hoe je de werkmap terugzet:\n${halfway.output}`);
if (halfway.output.includes("    at ")) fail(`de fout kwam met een stacktrace:\n${halfway.output}`);
if (spawnSync("git", ["status", "--porcelain"], { cwd: project, encoding: "utf8" }).stdout.trim() === "") fail("de update stopte, maar had niets geschreven: deze stap bewijst dan niets over een halve werkmap");
git(["stash", "--include-untracked", "--quiet"]);
if (spawnSync("git", ["status", "--porcelain"], { cwd: project, encoding: "utf8" }).stdout.trim() !== "") fail("na git stash --include-untracked is de werkmap niet schoon");
writeFileSync(envExample, envBefore);
git(["add", "-A"]);
git(["-c", "user.name=update", "-c", "user.email=update@voorbeeld.invalid", "commit", "--quiet", "-m", "De eindmarker hersteld"]);
const repaired = tooling(project, project, ["update", "--from", newer]);
if (repaired.status !== 0) fail(`de update na het herstel gaf exitcode ${repaired.status}:\n${repaired.output}`);
if (!readFileSync(join(project, "components", "ui", "empty-state.tsx"), "utf8").includes(MARK_LATER)) fail("de update na het herstel heeft het gewijzigde bestand niet meegenomen");
git(["add", "-A"]);
git(["-c", "user.name=update", "-c", "user.email=update@voorbeeld.invalid", "commit", "--quiet", "-m", "Na het herstel"]);
console.log("  de fout noemt .env.example en de weg terug, zonder stacktrace; na git stash en het herstel loopt de update door");

console.log("\n6d. Een overgenomen bestand teruggeven aan het template: uit de lock, weg uit de werkmap, en de update zet het terug");
const lockPath = join(project, "template.lock.json");
const lockBack = JSON.parse(readFileSync(lockPath, "utf8"));
if (!lockBack.adopted.includes("components/ui/chip.tsx")) fail("components/ui/chip.tsx staat niet meer als overgenomen in de lock; deze stap bewijst dan niets");
lockBack.adopted = lockBack.adopted.filter((path) => path !== "components/ui/chip.tsx");
delete lockBack.adoptedSource["components/ui/chip.tsx"];
writeFileSync(lockPath, `${JSON.stringify(lockBack, null, 2)}\n`);
rmSync(join(project, "components", "ui", "chip.tsx"));
git(["add", "-A"]);
git(["-c", "user.name=update", "-c", "user.email=update@voorbeeld.invalid", "commit", "--quiet", "-m", "Een overgenomen bestand teruggeven"]);
const returned = tooling(project, project, ["update", "--from", newer]);
if (returned.status !== 0) fail(`de update na het teruggeven gaf exitcode ${returned.status}:\n${returned.output}`);
const returnedText = readFileSync(join(project, "components", "ui", "chip.tsx"), "utf8");
if (returnedText !== readFileSync(join(newer, "components", "ui", "chip.tsx"), "utf8")) fail("het teruggegeven bestand is niet gelijk aan dat van het template");
const lockAfterReturn = JSON.parse(readFileSync(lockPath, "utf8"));
if (lockAfterReturn.adopted.includes("components/ui/chip.tsx") || lockAfterReturn.files["components/ui/chip.tsx"] === undefined) fail("de lock kent het teruggegeven bestand niet als bestand van het template");
const verifyReturned = tooling(project, project, ["verify"]);
if (verifyReturned.status !== 0) fail(`verify is rood na het teruggeven:\n${verifyReturned.output}`);
git(["add", "-A"]);
git(["-c", "user.name=update", "-c", "user.email=update@voorbeeld.invalid", "commit", "--quiet", "-m", "Na het teruggeven"]);
console.log("  het bestand is weer dat van het template, de lock kent het als owned, en verify is schoon");

console.log("\n7. Een nieuwe bron in project.config.json houdt apply niet tegen, een wijziging erbij wel");
const configPath = join(project, "project.config.json");
const configText = readFileSync(configPath, "utf8");
const config = JSON.parse(configText);
config.template = { ...(config.template ?? {}), source: "https://github.com/voorbeeld/template.git" };
writeFileSync(configPath, `${JSON.stringify(config, null, 4)}\n`);
const withSource = tooling(project, project, ["apply"]);
if (withSource.status !== 0) fail(`apply weigerde een werkmap met alleen een nieuwe bron:\n${withSource.output}`);
if (JSON.parse(readFileSync(join(project, "template.lock.json"), "utf8")).source !== config.template.source) fail("de lock heeft de nieuwe bron niet overgenomen");
git(["checkout", "--", "."]);
writeFileSync(configPath, `${JSON.stringify(config, null, 4)}\n`);
appendFileSync(join(project, "README.md"), "\nEen eigen regel die nog niet gecommit is.\n");
const withMore = tooling(project, project, ["apply"]);
if (withMore.status === 0 || !withMore.output.includes("nog niet gecommit")) fail(`apply had moeten weigeren met een wijziging naast de bron:\n${withMore.output}`);
git(["checkout", "--", "."]);
console.log("  alleen de bron: apply draait en de lock neemt hem over; met een wijziging erbij: apply weigert");

console.log("\nUpdatetest geslaagd.");
if (keep) console.log(`De mappen staan nog: ${base}`);
else rmSync(base, { recursive: true, force: true });

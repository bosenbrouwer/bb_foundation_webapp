/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readText, writeText } from "../lib/files";
import { emptyLock, hashText, writeLock } from "../lib/lock";
import { runReportBack } from "./report-back";
import { runSharing } from "./sharing";

/**
 * De opdracht in een nagemaakt project met git: een bestand van het template dat niet veranderde,
 * eigen code met een e-mailadres, een uitgesloten map, een klantdocument en een nepgeheim. Alles wat
 * van het project is, wordt hier neergezet en komt niet uit de werkmap (L-WERK-21).
 */
const source = process.cwd();
const TEMPLATE_FILE = "export const template = true;\n";
let root = "";
let output: string[] = [];

function git(...args: string[]): void {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
}

function makeProject(): string {
  const dir = mkdtempSync(join(tmpdir(), "kennis-delen-project-"));
  cpSync(join(source, "template", "manifest.json"), join(dir, "template", "manifest.json"));
  const owned = (text: string) => ({ module: "core", class: "owned" as const, hash: hashText(text), seeded: false, seededIn: null, sourceHash: null, shippedHash: null });
  writeLock(dir, {
    ...emptyLock("1.15.0", null, "2026-12-02T10:00:00Z"),
    files: {
      "lib/db/client.ts": owned(TEMPLATE_FILE),
      "template/manifest.json": owned(readText(join(dir, "template", "manifest.json"))),
    },
  });
  writeText(join(dir, "lib", "db", "client.ts"), TEMPLATE_FILE);
  writeText(join(dir, "lib", "domain", "orders.ts"), "// Vragen: piet@klantbedrijf.nl\nexport const orders = [];\n");
  writeText(join(dir, ".sharingignore"), "# code van de klant\nlib/klant/\n");
  writeText(join(dir, "lib", "klant", "api.ts"), "export const api = 1;\n");
  writeText(join(dir, "docs", "bronnen", "offerte.md"), "# Offerte\n");
  /* In stukken, zodat de scans van deze repo het testbestand zelf niet aanwijzen. */
  writeText(join(dir, "lib", "ai", "key.ts"), `export const key = "${["sk-ant-", "api03-", "Q1w2E3r4T5y6U7i8O9p0A1s2"].join("")}";\n`);
  return dir;
}

beforeEach(() => {
  root = makeProject();
  git("init", "-q");
  git("add", "-A");
  output = [];
  vi.spyOn(console, "log").mockImplementation((...parts: unknown[]) => void output.push(parts.join(" ")));
  vi.spyOn(console, "error").mockImplementation((...parts: unknown[]) => void output.push(parts.join(" ")));
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

describe("pnpm template:sharing", () => {
  it("toont wat meegaat en wat niet, en meldt een geheim met exitcode 1", () => {
    expect(runSharing(root, [])).toBe(1);
    const text = output.join("\n");
    expect(text).toContain("2 bestanden: 2 eigen, 0 ingevulde seeds, 0 aangepast van het template");
    expect(text).toMatch(/lib\/domain\/\s+1/);
    expect(text).toContain("1 bestand via .sharingignore");
    expect(text).toContain("1 bestand in docs/bronnen/");
    expect(text).toContain("lib/ai/key.ts: lijkt een geheim te bevatten (sleutel van Anthropic, regel 1)");
    expect(text).toContain("1 keer een e-mailadres, telefoonnummer of IBAN vervangen door [verwijderd], in 1 bestand");
    expect(text).toContain("https://github.com/apps/");
    expect(text).not.toContain("lib/db/client.ts");
    expect(text).not.toContain("Q1w2E3r4");
  });

  it("geeft 0 zonder geheim, en --all noemt elk bestand", () => {
    git("rm", "-q", "--cached", "lib/ai/key.ts");
    expect(runSharing(root, ["--all"])).toBe(0);
    const text = output.join("\n");
    expect(text).toContain("    .sharingignore");
    expect(text).toContain("    lib/domain/orders.ts");
  });

  it("weigert een onbekende optie en een map zonder git", () => {
    expect(runSharing(root, ["--send"])).toBe(1);
    rmSync(join(root, ".git"), { recursive: true, force: true });
    output = [];
    expect(runSharing(root, [])).toBe(1);
    expect(output.join("\n")).toContain("geen git-repo");
  });
});

describe("pnpm template:report-back na 1.15.0", () => {
  it("verwijst naar de app en toont wat meegaat, ook met de oude opties", () => {
    git("rm", "-q", "--cached", "lib/ai/key.ts");
    expect(runReportBack(root, ["--sent", "12"])).toBe(0);
    const text = output.join("\n");
    expect(text).toContain("sinds template 1.15.0 via de app voor kennisdeling");
    expect(text).toContain("2 bestanden: 2 eigen");
  });
});

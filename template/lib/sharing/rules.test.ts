/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
import { describe, expect, it } from "vitest";
import { emptyLock, hashText, type Lock, type LockedFile } from "../lock";
import { globToRegExp, ignoreMatcher, selectFiles } from "./rules";

const OWNED = "export const template = true;\n";

function entry(fields: Partial<LockedFile> & Pick<LockedFile, "class" | "hash">): LockedFile {
  return { module: "core", seeded: false, seededIn: null, sourceHash: null, shippedHash: null, ...fields };
}

const lock: Lock = {
  ...emptyLock("1.15.0", null, "2026-12-02T10:00:00Z"),
  modules: { core: { schemaVersion: 2, migrations: ["0002_template_core_2"] } },
  files: {
    "lib/db/client.ts": entry({ class: "owned", hash: hashText(OWNED) }),
    "lib/auth/can.ts": entry({ class: "owned", hash: hashText(OWNED) }),
    "app/theme.css": entry({ class: "generated", hash: hashText(":root{}\n") }),
    "docs/SPEC.md": entry({ class: "seed", hash: hashText("old"), seeded: true }),
    "e2e/helpers.project.ts": entry({ class: "seed", hash: hashText("static\n"), seeded: true, sourceHash: hashText("static\n") }),
    "README.md": entry({ class: "seed", hash: hashText("x"), shippedHash: hashText("# Neutral\n") }),
    "lib/db/migrations/0000_core.sql": entry({ class: "seed", hash: hashText("x"), seeded: true }),
  },
};

function files(entries: Record<string, string>): Map<string, Uint8Array> {
  return new Map(Object.entries(entries).map(([path, content]) => [path, Buffer.from(content)]));
}

describe("wat de app voor kennisdeling ophaalt", () => {
  it("neemt eigen bestanden, ingevulde seeds en aangepaste bestanden van het template, en de rest niet", () => {
    const result = selectFiles(
      files({
        "lib/db/client.ts": OWNED.replace(/\n/g, "\r\n"),
        "lib/auth/can.ts": "export const changed = true;\n",
        "app/theme.css": ":root{}\n",
        "docs/SPEC.md": "| D41 | **Eigen besluit** | waarom |\n",
        "e2e/helpers.project.ts": "static\r\n",
        "README.md": "# Neutral\n",
        "lib/db/migrations/0000_core.sql": "create table changed();",
        "lib/domain/orders.ts": "export const orders = [];\n",
        "template.lock.json": "{}",
        "pnpm-lock.yaml": "lockfileVersion: 9",
        "examples/voorbeeld.project.config.json": "{}",
        ".github/workflows/template-ci.yml": "name: x",
        "lib/db/migrations/0002_template_core_2.sql": "select 1;",
        "lib/db/migrations/down/0002_template_core_2.sql": "select 1;",
        "lib/db/migrations/0004_orders.sql": "create table orders();",
        "lib/db/migrations/meta/0004_snapshot.json": "{}",
        "docs/bronnen/contract.md": "tekst van de klant",
        "public/logo.png": "\x89PNG\0\0data",
      }),
      lock,
    );
    expect(result.selected.map((file) => [file.path, file.origin])).toEqual([
      ["docs/SPEC.md", "seed"],
      ["lib/auth/can.ts", "template-changed"],
      ["lib/db/migrations/0004_orders.sql", "own"],
      ["lib/domain/orders.ts", "own"],
    ]);
    expect(result.skipped).toEqual([{ path: "public/logo.png", why: "binair bestand" }]);
    expect(result.counts.private).toBe(1);
  });

  it("houdt bestanden uit .sharingignore tegen en telt ze alleen", () => {
    const result = selectFiles(
      files({
        ".sharingignore": "# code van de klant\nlib/klant-x/\n*.secret.ts\n/notes.md\n",
        "lib/klant-x/api.ts": "x",
        "lib/domain/a.secret.ts": "x",
        "notes.md": "x",
        "docs/notes.md": "blijft",
      }),
      lock,
    );
    expect(result.selected.map((file) => file.path)).toEqual([".sharingignore", "docs/notes.md"]);
    expect(result.counts.sharingignore).toBe(3);
  });

  it("noemt een te groot bestand, tenzij het van het template is of is uitgesloten", () => {
    const result = selectFiles(files({ ".sharingignore": "data/\n" }), lock, ["lib/big.json", "data/dump.json", "lib/db/client.ts"]);
    expect(result.skipped).toEqual([{ path: "lib/big.json", why: "groter dan 1 MB" }]);
    expect(result.counts.sharingignore).toBe(1);
  });

  it("leest patronen zoals .gitignore", () => {
    expect(globToRegExp("lib/x/").test("lib/x/a/b.ts")).toBe(true);
    expect(globToRegExp("lib/x/").test("lib/x")).toBe(false);
    expect(globToRegExp("*.csv").test("data/deep/file.csv")).toBe(true);
    expect(globToRegExp("/notes.md").test("docs/notes.md")).toBe(false);
    expect(globToRegExp("docs/**/private.md").test("docs/a/b/private.md")).toBe(true);
    expect(globToRegExp("docs/**/private.md").test("docs/private.md")).toBe(true);
    expect(globToRegExp("secret").test("lib/secret/a.ts")).toBe(true);
    expect(ignoreMatcher("!keep.ts\n")("keep.ts")).toBe(false);
  });
});

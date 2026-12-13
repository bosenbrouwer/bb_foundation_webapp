/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
import { describe, expect, it } from "vitest";
import { drizzleTimeoutMs, droppedTables, indexAtStart, migrationName, numberingCollision, pendingSchemaSteps, withDownInFront } from "./drizzle";
import type { ModuleManifest } from "./manifest";

const moduleWith = (schemaVersion: number, migrations: ModuleManifest["migrations"]): ModuleManifest => ({ schemaVersion, migrations }) as ModuleManifest;
const step = (version: number) => ({ down: `modules/x/migrations/${version}/down.sql`, custom: null, customDown: null });

describe("welke schemaversies een project nog mist", () => {
  const twoVersions = moduleWith(2, { "1": step(1), "2": step(2) });

  it("geeft een vers project elke versie, in volgorde", () => {
    expect(pendingSchemaSteps(twoVersions, 0).map((one) => one.version)).toEqual([1, 2]);
  });

  it("geeft een bestaand project alleen wat erbij kwam, en niets als het bij is", () => {
    expect(pendingSchemaSteps(twoVersions, 1).map((one) => one.version)).toEqual([2]);
    expect(pendingSchemaSteps(twoVersions, 2)).toEqual([]);
  });

  it("slaat een versie zonder migratie in het manifest over: die reist met de wortel mee", () => {
    expect(pendingSchemaSteps(moduleWith(2, { "2": step(2) }), 0).map((one) => one.version)).toEqual([2]);
  });
});

describe("het nummer van de volgende migratie", () => {
  const journal = (...idx: number[]) => idx.map((one) => ({ idx: one }));

  it("is vrij als de bestanden gelijk lopen met het journal", () => {
    const files = ["0000_core.sql", "0001_core_guards.sql", "down/0000_core.sql", "meta/0000_snapshot.json", "meta/0001_snapshot.json", "meta/_journal.json", "README.md"];
    expect(numberingCollision(journal(0, 1), files)).toBeUndefined();
    expect(numberingCollision([], ["README.md", "meta/_journal.json"])).toBeUndefined();
  });

  it("botst als de bestanden voorlopen op het journal, en noemt het hoogste nummer", () => {
    /* Het geval uit een project: de laatste migratie heet 0256, maar staat op index 247. */
    const files = ["0247_x.sql", "0248_y.sql", "0256_z.sql", "meta/0248_snapshot.json", "meta/0256_snapshot.json", "down/0256_z.sql"];
    expect(numberingCollision(journal(246, 247), files)).toEqual({
      next: 248,
      highest: 256,
      taken: ["0248_y.sql", "0256_z.sql", "down/0256_z.sql", "meta/0248_snapshot.json", "meta/0256_snapshot.json"],
    });
  });

  it("botst ook als alleen een snapshot het nummer al draagt", () => {
    expect(numberingCollision(journal(0, 1), ["0000_a.sql", "0001_b.sql", "meta/0002_snapshot.json"])?.taken).toEqual(["meta/0002_snapshot.json"]);
  });

  it("telt de regels als het journal geen idx draagt", () => {
    expect(numberingCollision([{}, {}], ["0001_b.sql"])).toBeUndefined();
    expect(numberingCollision([{}, {}], ["0002_c.sql"])?.next).toBe(2);
  });
});

describe("de naam van een migratie van een module", () => {
  it("maakt van een koppelteken een liggend streepje en zet custom erachter", () => {
    expect(migrationName("auth-password", 1)).toBe("template_auth_password_1");
    expect(migrationName("core", 2, true)).toBe("template_core_2_custom");
  });
});

describe("de terugweg van een latere schemaversie die in de eerste migratie is opgegaan", () => {
  const first = '-- Terugweg van versie 1.\ndrop table if exists "een";\n';
  const second = '-- Terugweg van versie 2.\ndrop table if exists "twee";\n';
  const third = '-- Terugweg van versie 3.\nalter table "een" drop column if exists "drie";\n';

  it("komt vooraan: eerst terug wat het laatst bijkwam", () => {
    const combined = withDownInFront(first, second);
    expect(combined.indexOf('"twee"')).toBeLessThan(combined.indexOf('"een"'));
    expect(combined.endsWith(first)).toBe(true);
  });

  it("houdt bij drie versies de omgekeerde volgorde aan", () => {
    const combined = withDownInFront(withDownInFront(first, second), third);
    expect([combined.indexOf('"drie"'), combined.indexOf('"twee"'), combined.indexOf("versie 1")]).toEqual([...[combined.indexOf('"drie"'), combined.indexOf('"twee"'), combined.indexOf("versie 1")]].sort((a, b) => a - b));
    expect(combined.indexOf('"drie"')).toBeGreaterThan(-1);
  });

  it("verandert niets als ze er al in staat, zodat een tweede apply geen verschil geeft", () => {
    const once = withDownInFront(first, second);
    expect(withDownInFront(once, second)).toBe(once);
  });

  it("verandert niets bij een lege terugweg", () => {
    expect(withDownInFront(first, "  \n")).toBe(first);
  });
});

describe("welke modules de hele ronde in de schema-index staan", () => {
  const applied = ["core", "jobs", "files", "ai"];
  const versions: Record<string, number> = { core: 1, jobs: 0, files: 1, ai: 1 };
  const versionOf = (name: string): number => versions[name] ?? 0;

  it("houdt een module die al tabellen heeft erin, ook als ze een nieuwe schemaversie krijgt", () => {
    /* core en ai krijgen allebei versie 2: viel ai weg tot haar beurt, dan gooide de migratie van core haar tabellen weg. */
    expect(indexAtStart(applied, ["core", "ai"], versionOf)).toEqual(["core", "jobs", "files", "ai"]);
  });

  it("laat alleen een module zonder schema tot nu toe wachten op haar beurt", () => {
    expect(indexAtStart(applied, ["jobs"], versionOf)).toEqual(["core", "files", "ai"]);
    expect(indexAtStart(applied, ["jobs", "ai"], versionOf)).toEqual(["core", "files", "ai"]);
  });

  it("verandert niets als er niets openstaat", () => {
    expect(indexAtStart(applied, [], versionOf)).toEqual(applied);
  });
});

describe("een migratie van het template die een tabel weggooit", () => {
  it("vindt de tabel zoals drizzle-kit hem schrijft", () => {
    expect(droppedTables('ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint\nDROP TABLE "ai_requests" CASCADE;--> statement-breakpoint\nDROP TABLE "ai_model_prices" CASCADE;')).toEqual(["ai_requests", "ai_model_prices"]);
  });

  it("vindt hem ook met if exists, een schema ervoor en kleine letters", () => {
    expect(droppedTables('drop table if exists "public"."jobs";')).toEqual(["public.jobs"]);
    expect(droppedTables("DROP  TABLE outbox;")).toEqual(["outbox"]);
  });

  it("slaat niet aan op wat geen tabel weggooit", () => {
    expect(droppedTables('DROP POLICY "app_all" ON "users";\nDROP INDEX "users_email_idx";\nALTER TABLE "users" DROP COLUMN "x";\nDROP TYPE "status";')).toEqual([]);
    expect(droppedTables('CREATE TABLE "drop_table_log" ("id" uuid);')).toEqual([]);
  });
});

describe("de tijd die drizzle-kit krijgt", () => {
  it("is een minuut, tenzij het project meer vraagt", () => {
    expect(drizzleTimeoutMs({})).toBe(60_000);
    expect(drizzleTimeoutMs({ DRIZZLE_KIT_TIMEOUT_MS: "300000" })).toBe(300_000);
    expect(drizzleTimeoutMs({ DRIZZLE_KIT_TIMEOUT_MS: " 120000 " })).toBe(120_000);
  });

  it("negeert een waarde die geen heel aantal milliseconden boven nul is", () => {
    for (const value of ["", "0", "-5", "5m", "1e6", "12.5", "NaN"]) expect(drizzleTimeoutMs({ DRIZZLE_KIT_TIMEOUT_MS: value }), value).toBe(60_000);
  });
});

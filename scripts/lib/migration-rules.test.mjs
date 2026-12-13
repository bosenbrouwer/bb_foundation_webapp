/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
import { describe, expect, it } from "vitest";
import { enumValuesUsedTooSoon, numberingCollision, numberingProblem, timestampsOutOfOrder } from "./migration-rules.mjs";

describe("een nieuwe enumwaarde in hetzelfde bestand", () => {
  it("ziet het gebruik van de waarde", () => {
    const sql = `ALTER TYPE "status" ADD VALUE 'archived';\nUPDATE "orders" SET "status" = 'archived' WHERE "closed";`;
    expect(enumValuesUsedTooSoon(sql)).toEqual(["archived"]);
  });

  it("zwijgt als de waarde alleen wordt toegevoegd", () => {
    expect(enumValuesUsedTooSoon(`ALTER TYPE "status" ADD VALUE IF NOT EXISTS 'archived';`)).toEqual([]);
  });

  it("ziet dezelfde tekst in een tweede enum niet als gebruik", () => {
    const sql = `ALTER TYPE "order_status" ADD VALUE 'archived';\nALTER TYPE "invoice_status" ADD VALUE 'archived';`;
    expect(enumValuesUsedTooSoon(sql)).toEqual([]);
  });

  it("ziet dezelfde tekst in een nieuw type niet als gebruik", () => {
    const sql = `ALTER TYPE "order_status" ADD VALUE 'archived';\nCREATE TYPE "public"."invoice_status" AS ENUM('open', 'archived');`;
    expect(enumValuesUsedTooSoon(sql)).toEqual([]);
  });

  it("blijft afgaan als de waarde ook echt wordt gebruikt", () => {
    const sql = `ALTER TYPE "a" ADD VALUE 'x';\nALTER TYPE "b" ADD VALUE 'x';\nALTER TABLE "t" ALTER COLUMN "s" SET DEFAULT 'x';`;
    expect(enumValuesUsedTooSoon(sql)).toEqual(["x"]);
  });

  it("telt een waarde in BEFORE of AFTER wel als gebruik", () => {
    const sql = `ALTER TYPE "a" ADD VALUE 'x';\nALTER TYPE "a" ADD VALUE 'y' AFTER 'x';`;
    expect(enumValuesUsedTooSoon(sql)).toEqual(["x"]);
  });
});

describe("de tijdstempels in het journal", () => {
  const journal = [
    { tag: "0000_start", when: 100 },
    { tag: "0001_van_main", when: 300 },
    { tag: "0002_van_de_branch", when: 200 },
  ];

  it("vindt een nieuwe migratie met een ouder tijdstempel dan haar voorganger", () => {
    expect(timestampsOutOfOrder(journal, new Set(["0000_start", "0001_van_main"]))).toEqual([{ tag: "0002_van_de_branch", when: 200, after: "0001_van_main", afterWhen: 300 }]);
  });

  it("laat met rust wat al op de hoofdbranch staat", () => {
    expect(timestampsOutOfOrder(journal, new Set(journal.map((entry) => entry.tag)))).toEqual([]);
  });

  it("vergelijkt met de nieuwste van alles wat ervoor staat, niet alleen met de buurman", () => {
    const entries = [...journal, { tag: "0003_nog_een", when: 250 }];
    expect(timestampsOutOfOrder(entries, new Set(["0000_start", "0001_van_main", "0002_van_de_branch"]))).toEqual([{ tag: "0003_nog_een", when: 250, after: "0001_van_main", afterWhen: 300 }]);
  });

  it("weigert ook een gelijk tijdstempel: de loop vraagt om nieuwer, niet om even oud", () => {
    expect(timestampsOutOfOrder([journal[0], { tag: "0001_tegelijk", when: 100 }], new Set(["0000_start"]))).toHaveLength(1);
  });

  it("zwijgt bij een journal dat oploopt", () => {
    expect(timestampsOutOfOrder([journal[0], journal[1], { tag: "0002_later", when: 400 }], new Set())).toEqual([]);
  });
});

describe("het nummer van de volgende migratie", () => {
  const entries = [{ idx: 0 }, { idx: 1 }];

  it("is vrij als de bestanden gelijk lopen met het journal", () => {
    expect(numberingCollision(entries, ["0000_a.sql", "0001_b.sql", "down/0001_b.sql", "meta/0001_snapshot.json", "meta/_journal.json"])).toBeUndefined();
    expect(numberingProblem(entries, ["0000_a.sql", "0001_b.sql"])).toBeUndefined();
  });

  it("botst als een bestand het volgende nummer al draagt", () => {
    expect(numberingCollision(entries, ["0000_a.sql", "0001_b.sql", "0002_c.sql", "meta/0003_snapshot.json"])).toEqual({ next: 2, highest: 3, taken: ["0002_c.sql", "meta/0003_snapshot.json"] });
  });

  it("zegt wat er moet gebeuren", () => {
    const problem = numberingProblem(entries, ["0002_c.sql"]) ?? "";
    expect(problem).toContain("0002");
    expect(problem).toContain('"idx" van de laatste regel op 2');
    expect(problem).toContain("heet dan 0003");
  });

  it("telt een journal zonder idx naar het aantal regels", () => {
    expect(numberingCollision([{}, {}], ["0002_c.sql"])?.next).toBe(2);
  });

  it("begint bij nul als er nog geen journal is", () => {
    expect(numberingCollision([], ["0000_a.sql"])?.next).toBe(0);
  });
});

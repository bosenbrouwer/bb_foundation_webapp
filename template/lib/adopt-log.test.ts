/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
import { describe, expect, it } from "vitest";
import { emptyLogText, parseAdopted, withAdopted } from "./adopt-log";

describe("de administratie van overgenomen bestanden", () => {
  it("is leeg zoals de seed hem klaarzet", () => {
    expect(parseAdopted(emptyLogText())).toEqual([]);
  });

  it("zet een overgenomen bestand met de reden in de tabel, en leest hem terug", () => {
    const once = withAdopted(emptyLogText(), { path: "lib/db/client.ts", date: "2026-11-21", reason: "een luisteraar | op fouten\nnodig" });
    const twice = withAdopted(once, { path: "components/ui/chip.tsx", date: "2026-11-22", reason: "eigen kleur" });
    expect(parseAdopted(twice)).toEqual([
      { path: "lib/db/client.ts", date: "2026-11-21", reason: "een luisteraar / op fouten nodig" },
      { path: "components/ui/chip.tsx", date: "2026-11-22", reason: "eigen kleur" },
    ]);
  });

  it("werkt ook in een administratie van vóór 1.15.0, met de oude delen erna", () => {
    const old = `${emptyLogText()}\n## Verstuurd\n\n| Datum | Issue | Punten |\n|---|---|---|\n| 2026-11-21 | #12 | P-01 |\n`;
    const text = withAdopted(old, { path: "a.ts", date: "2026-12-02", reason: "omdat" });
    expect(parseAdopted(text)).toEqual([{ path: "a.ts", date: "2026-12-02", reason: "omdat" }]);
    expect(text).toContain("| 2026-11-21 | #12 | P-01 |");
  });

  it("behoudt Windows-regeleinden en de tekst die het project eromheen schreef", () => {
    const own = emptyLogText().replace("## Overgenomen bestanden", "Een eigen alinea.\n\n## Overgenomen bestanden").replace(/\n/g, "\r\n");
    const text = withAdopted(own, { path: "a.ts", date: "2026-11-21", reason: "omdat" });
    expect(text).toContain("Een eigen alinea.\r\n");
    expect(text).not.toMatch(/[^\r]\n/);
    expect(parseAdopted(text)).toHaveLength(1);
  });

  it("maakt een ontbrekende sectie aan in plaats van te weigeren", () => {
    const text = withAdopted("# Terugmeldingen\n\nAlleen een kop.\n", { path: "b.ts", date: "2026-11-21", reason: "x" });
    expect(parseAdopted(text)).toEqual([{ path: "b.ts", date: "2026-11-21", reason: "x" }]);
  });
});

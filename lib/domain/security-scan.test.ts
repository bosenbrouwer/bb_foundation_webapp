/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
import { describe, expect, it } from "vitest";
import { addDays, evaluateScans, parseScanLog } from "./security-scan";

function block(live: string, rows: string[] = []): string {
  return [
    "# Veiligheid",
    "",
    "## Beveiligingsscans",
    "",
    `Live sinds: ${live}`,
    "",
    "| Datum | Commit | Scan | Vondsten | Besluit |",
    "|---|---|---|---|---|",
    ...rows,
    "",
    "## Afspraken",
    "",
    "| 2026-01-01 | x | repo | 0 | hoort niet bij de scans |",
  ].join("\n");
}

describe("de verplichte beveiligingsscan", () => {
  it("leest de livedatum en alleen de rijen in het eigen blok", () => {
    const log = parseScanLog(block("2026-10-01", ["| 2026-11-02 | `abc1234` | repo | 3 | alle dicht |", "| 2026-11-20 | def5678 | cloudflare | 0 | geen |", "| (datum) | | repo | | |"]));
    expect(log.found).toBe(true);
    expect(log.liveSince).toBe("2026-10-01");
    expect(log.rows.map((row) => [row.date, row.commit, row.kind])).toEqual([
      ["2026-11-02", "abc1234", "repo"],
      ["2026-11-20", "def5678", "cloudflare"],
    ]);
  });

  it("telt op de kalender, ook over een maand en een jaar heen", () => {
    expect(addDays("2026-11-02", 90)).toBe("2027-01-31");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });

  it("weigert als het bestand of het blok ontbreekt", () => {
    expect(evaluateScans(undefined, "2026-12-02").state).toBe("fail");
    expect(evaluateScans("# Veiligheid\n", "2026-12-02").message).toContain("handleiding 30");
  });

  it("waarschuwt vóór de livegang, en weigert erna zonder scan", () => {
    expect(evaluateScans(block("nog niet"), "2026-12-02").state).toBe("warning");
    expect(evaluateScans(block("2026-12-31"), "2026-12-02").state).toBe("warning");
    const live = evaluateScans(block("2026-11-01"), "2026-12-02");
    expect(live.state).toBe("fail");
    expect(live.message).toContain("live sinds 2026-11-01");
  });

  it("telt alleen een scan van de hele repo voor de termijn van 90 dagen", () => {
    const onlyBranch = evaluateScans(block("2026-11-01", ["| 2026-11-30 | a | branch | 0 | |", "| 2026-11-30 | a | cloudflare | 0 | |"]), "2026-12-02");
    expect(onlyBranch.state).toBe("fail");
  });

  it("is goed binnen de termijn, meldt het twee weken vooraf, en weigert erna als de tool live is", () => {
    const text = block("2026-10-01", ["| 2026-09-15 | a | repo | 2 | dicht |", "| 2026-11-02 | b | repo | 0 | |"]);
    const ok = evaluateScans(text, "2026-12-02");
    expect(ok.state).toBe("ok");
    expect(ok.lastRepoScan?.date).toBe("2026-11-02");
    expect(ok.dueOn).toBe("2027-01-31");
    expect(evaluateScans(text, "2027-01-17").state).toBe("due-soon");
    expect(evaluateScans(text, "2027-01-31").state).toBe("due-soon");
    expect(evaluateScans(text, "2027-02-01").state).toBe("fail");
    expect(evaluateScans(text.replace("Live sinds: 2026-10-01", "Live sinds: nog niet"), "2027-02-01").state).toBe("warning");
  });

  it("leest de analyse van het aanvalsoppervlak als eigen soort, die niet telt voor de termijn", () => {
    const log = parseScanLog(block("2026-11-01", ["| 2026-11-20 | a | attack-surface | 1 | dicht |"]));
    expect(log.rows.map((row) => row.kind)).toEqual(["attack-surface"]);
    expect(evaluateScans(block("2026-11-01", ["| 2026-11-20 | a | attack-surface | 1 | dicht |"]), "2026-12-02").state).toBe("fail");
  });

  it("raadt de analyse van het aanvalsoppervlak aan als die ontbreekt, zonder het oordeel te veranderen", () => {
    const repoOnly = block("2026-10-01", ["| 2026-11-02 | b | repo | 0 | |"]);
    const without = evaluateScans(repoOnly, "2026-12-02");
    expect(without.state).toBe("ok");
    expect(without.advice).toContain("attack-surface");
    const both = evaluateScans(block("2026-10-01", ["| 2026-11-02 | b | repo | 0 | |", "| 2026-11-03 | b | attack-surface | 0 | |"]), "2026-12-02");
    expect(both.state).toBe("ok");
    expect(both.advice).toBeNull();
    expect(evaluateScans(block("nog niet"), "2026-12-02").advice).toContain("attack-surface");
    expect(evaluateScans(undefined, "2026-12-02").advice).toBeNull();
  });

  it("negeert een scan met een datum in de toekomst", () => {
    expect(evaluateScans(block("2026-11-01", ["| 2027-01-10 | a | repo | 0 | |"]), "2026-12-02").state).toBe("fail");
  });
});

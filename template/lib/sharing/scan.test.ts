/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
import { describe, expect, it } from "vitest";
import { findSecrets, redact, validIban } from "./scan";

/** In stukken, zodat de geheimenscans van deze repo het testbestand zelf niet aanwijzen. */
const fake = (...parts: string[]): string => parts.join("");

describe("de scan van de app voor kennisdeling", () => {
  it("vindt de soorten geheimen die een project kan lekken, met de regel", () => {
    const samples = [
      fake("-----BEGIN ", "RSA PRIVATE KEY-----"),
      fake("const key = '", "sk-ant-", "api03-", "A1b2C3d4E5f6G7h8I9j0K1l2", "';"),
      fake("token: ", "ghp_", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"),
      fake("AKIA", "ABCDEFGHIJKLMNOP"),
      fake("DATABASE_URL=postgres://app:", "Xy7pQ2vR9s", "@ep-x.eu-central-1.aws.neon.tech/db"),
      fake('const password = "', "Zx81mQ4vLw0pRt7sYu2Kd5Hn", '";'),
      fake("AUTH_MICROSOFT_ENTRA_ID_SECRET=abc", "8Q~", "abcdefghijklmnopqrstuvwxyz0123456"),
    ];
    expect(findSecrets(["// onschuldig", ...samples].join("\n")).map((item) => item.line)).toEqual([2, 3, 4, 5, 6, 7, 8]);
  });

  it("ziet voorbeelden en verwijzingen niet als geheim", () => {
    const text = [
      "DATABASE_URL=postgresql://USER:PASSWORD@HOST/DB",
      "DATABASE_URL=postgres://app:${DB_PASSWORD}@host/db",
      "const apiKey = process.env.ANTHROPIC_API_KEY;",
      'password: "your-password-here-please-change"',
      "const token = await getToken();",
    ].join("\n");
    expect(findSecrets(text)).toEqual([]);
  });

  it("vervangt e-mailadressen, telefoonnummers en IBAN's, maar geen voorbeelden", () => {
    const iban = fake("NL91", "ABNA", "0417", "1643", "00");
    const { text, counts } = redact(
      [
        "contact: jan.jansen@klant.nl",
        "test: user@example.org en a@b.invalid",
        "git@github.com:eigenaar/repo.git",
        "bel 06-12345678 of +31 20 123 4567",
        "const DIGITS = '0123456789';",
        `iban ${iban} en NL00 ABNA 0000 0000 00`,
        'import x from "@/lib/db";',
        "id 3f2a-0123456789-x",
      ].join("\n"),
    );
    expect(counts).toEqual({ email: 1, phone: 2, iban: 1 });
    expect(text).toContain("contact: [verwijderd]");
    expect(text).toContain("user@example.org");
    expect(text).toContain("git@github.com");
    expect(text).toContain("'0123456789'");
    expect(text).toContain("NL00 ABNA 0000 0000 00");
    expect(text).toContain("id 3f2a-0123456789-x");
  });

  it("controleert het nummer van een IBAN", () => {
    expect(validIban(fake("NL91ABNA", "0417164300"))).toBe(true);
    expect(validIban("NL92ABNA0417164300")).toBe(false);
  });
});

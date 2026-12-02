/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
/**
 * De twee controles van de app voor kennisdeling op elk bestand (besluit D37). Een bestand dat een
 * geheim lijkt te bevatten, gaat niet mee; de melding noemt de soort en de regel, nooit de waarde.
 * E-mailadressen, Nederlandse telefoonnummers en geldige IBAN's worden in de kopie vervangen.
 */

const PLACEHOLDER_PASSWORD = /^(?:password|pass|pw|passwd|secret|changeme|wachtwoord|user|postgres|x+|\*+|<[^>]*>|\$\{[^}]*\}|\[[^\]]*\]|\.\.\.)$/i;
const PLACEHOLDER_VALUE = /example|placeholder|changeme|your[_-]|voorbeeld|xxxx|\*\*\*\*/i;

interface SecretRule {
  readonly kind: string;
  readonly pattern: RegExp;
  readonly real?: (match: RegExpExecArray) => boolean;
}

const SECRET_RULES: readonly SecretRule[] = [
  { kind: "privésleutel", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { kind: "sleutel van Anthropic", pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
  { kind: "sleutel van OpenAI", pattern: /\bsk-(?!ant-)(?:proj-)?[A-Za-z0-9_-]{40,}/ },
  { kind: "token van GitHub", pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})/ },
  { kind: "sleutel van AWS", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { kind: "token van Slack", pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}/ },
  { kind: "sleutel van Stripe", pattern: /\b[sr]k_live_[A-Za-z0-9]{20,}/ },
  { kind: "sleutel van Google", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { kind: "geheim van Entra", pattern: /(?<![A-Za-z0-9_~.-])[A-Za-z0-9_~.-]{3}\dQ~[A-Za-z0-9_~.-]{31,34}(?![A-Za-z0-9_~.-])/ },
  { kind: "sleutel van Azure Storage", pattern: /AccountKey=[A-Za-z0-9+/=]{40,}/ },
  { kind: "JWT", pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  {
    kind: "verbindingsstring met wachtwoord",
    pattern: /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^\s:/@]+:([^\s@/]+)@/,
    real: (match) => !PLACEHOLDER_PASSWORD.test(match[1] ?? ""),
  },
  {
    kind: "wachtwoord of sleutel als tekst in de code",
    pattern: /\b(?:password|passwd|secret|token|api[_-]?key|client[_-]?secret)\b["']?\s*[:=]\s*["']([^"'\s]{20,})["']/i,
    real: (match) => {
      const value = match[1] ?? "";
      return /[A-Za-z]/.test(value) && /\d/.test(value) && !PLACEHOLDER_VALUE.test(value);
    },
  },
];

export interface SecretFinding {
  readonly kind: string;
  readonly line: number;
}

export function findSecrets(text: string): SecretFinding[] {
  const found: SecretFinding[] = [];
  text.split("\n").forEach((line, index) => {
    for (const rule of SECRET_RULES) {
      const match = rule.pattern.exec(line);
      if (match !== null && (rule.real === undefined || rule.real(match))) found.push({ kind: rule.kind, line: index + 1 });
    }
  });
  return found;
}

const REPLACEMENT = "[verwijderd]";
const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})\b/g;
const SAFE_EMAIL_DOMAIN = /(?:^|\.)(?:example\.(?:org|com|net)|invalid|test|localhost|users\.noreply\.github\.com)$/i;
const PHONE = /(?<![\w+-])(?:\+31|0031|0)[\s-]?[1-9](?:[\s-]?\d){8}(?![\w-])/g;
const IBAN = /(?<![A-Za-z0-9])[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?(?![A-Za-z0-9])/g;

/** De controle uit ISO 13616: het verschoven nummer modulo 97 is 1. */
export function validIban(candidate: string): boolean {
  const compact = candidate.replace(/ /g, "");
  if (compact.length < 15 || compact.length > 34) return false;
  let remainder = 0;
  for (const character of compact.slice(4) + compact.slice(0, 4)) {
    const value = /\d/.test(character) ? character : String(character.charCodeAt(0) - 55);
    for (const digit of value) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

export interface Redaction {
  readonly text: string;
  readonly counts: { readonly email: number; readonly phone: number; readonly iban: number };
}

export function redact(text: string): Redaction {
  const counts = { email: 0, phone: 0, iban: 0 };
  let result = text.replace(EMAIL, (match: string, domain: string) => {
    if (SAFE_EMAIL_DOMAIN.test(domain) || match.startsWith("git@")) return match;
    counts.email += 1;
    return REPLACEMENT;
  });
  result = result.replace(PHONE, (match) => {
    if (match.replace(/\D/g, "") === "0123456789") return match;
    counts.phone += 1;
    return REPLACEMENT;
  });
  result = result.replace(IBAN, (match) => {
    if (!validIban(match)) return match;
    counts.iban += 1;
    return REPLACEMENT;
  });
  return { text: result, counts };
}

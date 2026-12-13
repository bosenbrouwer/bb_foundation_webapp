/* template-owned (module jobs). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
/**
 * Wat een mislukte poging met een taak doet: het aantal pogingen erna, en of hij definitief mislukt.
 * Een pure functie, zodat de rand te testen is zonder database.
 *
 * **Het aantal past altijd in de kolom.** `jobs.attempts` is een `integer` (int4). Een getal
 * daarboven laat de update falen, en dan blijft de taak opgeëist en komt hij na elke lease terug.
 * "Meteen definitief" is daarom een eigen vlag en geen groot getal.
 */
import { MAX_ATTEMPTS } from "./constants";

/** De bovengrens van een `integer` in Postgres. */
export const MAX_INT4 = 2_147_483_647;

export interface FailureOutcome {
  readonly attempts: number;
  /** Definitief mislukt: de taak blijft op `failed` tot iemand op "opnieuw" drukt. */
  readonly final: boolean;
}

/**
 * @param attemptsSoFar het aantal pogingen vóór deze
 * @param definitive true als opnieuw proberen geen zin heeft, zoals bij een taak zonder handler
 */
export function failureOutcome(attemptsSoFar: number, definitive = false): FailureOutcome {
  const before = Number.isFinite(attemptsSoFar) ? Math.max(0, Math.trunc(attemptsSoFar)) : 0;
  const attempts = Math.min(before, MAX_INT4 - 1) + 1;
  return { attempts, final: definitive || attempts >= MAX_ATTEMPTS };
}

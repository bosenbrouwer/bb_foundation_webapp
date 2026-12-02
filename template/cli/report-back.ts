/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
/**
 * `pnpm template:report-back`: sinds 1.15.0 vervangen door de app voor kennisdeling (besluit D37, dat
 * het versturen uit D31 vervangt). De opdracht blijft bestaan zodat oude instructies niet in het niets
 * lopen: hij zegt wat er veranderde en toont wat de app ophaalt.
 */
import { runSharing } from "./sharing";

export function runReportBack(root: string, args: readonly string[]): number {
  console.log("Terugmelden gaat sinds template 1.15.0 via de app voor kennisdeling: die haalt je lessen, besluiten en");
  console.log("eigen code op zodra hij op je repo staat. Versturen met --send of --sent bestaat niet meer (handleiding 12).\n");
  const passed = args.filter((argument) => argument !== "--send" && argument !== "--sent" && !argument.startsWith("--sent=") && !/^#?\d+$/.test(argument));
  return runSharing(root, passed);
}

/* template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. */
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { Mark } from "@/components/brand/mark";
import { DevSignIn } from "@/components/login/dev-sign-in";
import { devLoginEnabled } from "@/lib/auth/providers/dev-login";
import { labels } from "@/lib/i18n/labels";
import { PROJECT } from "@/lib/project/config.generated";
import { LOGIN_BUTTONS, LOGIN_EXTRAS } from "@/lib/project/ui-registry.generated";

/**
 * Het inlogscherm. Eén kolom, gecentreerd: het merk, de titel, de knoppen van de toegepaste
 * inlogmodules, en wat de modules er verder bij zetten (zoals een hulpformulier).
 *
 * Dit scherm is publiek, dus er staat niets op dat een buitenstaander verder helpt: geen namen, geen
 * bedragen, geen versie en geen "wat er nieuw is" (besluit D36). Een versienummer is een vingerafdruk;
 * de versie en de highlights staan na het inloggen in de rail en onder Over.
 *
 * Voor `pnpm smoke:prod` draagt het scherm alleen een onzichtbare uitrolcode: de korte commit die
 * Vercel bij elke uitrol in `VERCEL_GIT_COMMIT_SHA` zet, of `local` zonder Vercel. Buiten de repo van
 * het project zegt die code niets.
 */
export const metadata = { title: labels.login.title };

const BUILD_ID = (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7) || "local";

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await auth();
  if (session?.user !== undefined && session.user.id !== "") redirect(PROJECT.homePath);

  const { error } = await searchParams;

  return (
    <main className="grid min-h-svh place-items-center px-6 py-12">
      <div className="w-full max-w-[26rem]">
        <Mark className="text-[28px]" />

        <h1 className="mt-8 text-[26px] leading-tight">{labels.login.title}</h1>

        {error !== undefined && (
          <div role="alert" className="rounded-md border-destructive/25 bg-destructive-bg text-destructive-foreground mt-5 border px-3.5 py-3 text-[13px]">
            {labels.login.failed}
          </div>
        )}

        <div className="mt-6 flex flex-col gap-6">
          {LOGIN_BUTTONS.map((Button, index) => (
            <Button key={index} />
          ))}
        </div>

        {LOGIN_EXTRAS.map((Extra, index) => (
          <div key={index} className="mt-4">
            <Extra />
          </div>
        ))}

        {devLoginEnabled && <DevSignIn />}

        <footer className="text-subtle-foreground mt-10 flex items-center gap-3 text-[11px]">
          <span>{labels.app.organisation}</span>
          <span hidden data-build={BUILD_ID} />
        </footer>
      </div>
    </main>
  );
}

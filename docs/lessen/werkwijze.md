<!-- template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. -->
# Lessen: werkwijze

Niet over een techniek maar over hoe je bouwt: de versie in beeld, de batterij, huisregels,
koppelingen die echt werken, wachtrijen, fail closed, scripts op productie en foutrapportage. De
vorm van elke les staat in [README.md](README.md).

## L-WERK-01 De versie in beeld, en per versie wat er met de hand moet

**Symptoom.** Een ronde zoeken naar een fout die al gerepareerd was maar nog niet in de openstaande
browser stond.

**Oorzaak.** Zonder zichtbare versie is "werkt het al?" niet te beantwoorden.

**Regel.** Eén constante `APP_VERSION`, zichtbaar in de rail, alleen na het inloggen: vóór de inlog
staat geen versie, want een versienummer is een vingerafdruk (D36). Elke PR hoogt
hem op en heet ernaar; de eerste positie alleen op besluit van de eigenaar. Twee release-notes: een
volledige voor bouwers en een korte in gewone taal voor gebruikers, met een verplichte rubriek "Let
op bij bijwerken" zodra er handwerk is. Na elke uitrol een rooktest die alleen leest. Wat gebruikers
buiten de organisatie zien, achter een instelling, zodat terugdraaien een schakelaar is en geen
release.

**Afgedwongen door.** `lib/version.ts`, `pnpm smoke:prod` (geen versie op het inlogscherm, en de
uitrol bevat de commit van de werkkopie), `e2e/01-sign-in-screen.spec.ts` (geen versie vóór de
inlog), `e2e/02-about.spec.ts` (de versiekop in de korte notes). Patroon `versie-zichtbaar`.

## L-WERK-02 Een goedkope batterij, en echt bewijs tegen een echte database

**Symptoom.** Ruim duizend unittests stonden niet in CI en draaiden alleen als iemand eraan dacht.
Een overgeslagen e2e-job leest als groen.

**Oorzaak.** Wat niet in de poort staat, gebeurt uiteindelijk niet.

**Regel.** Bij elke wijziging de hele batterij, goedkoopste eerst: typecheck, lint plus huisregels,
unittests op pure functies in eigen bestanden, migratiecheck, driftcheck, contrast, build zonder
`.env.local`. Daarna tegen een wegwerpbranch: controlescripts (transactie die terugrolt, L-DRZ-13)
voor autorisatie in de query, constraints en idempotentie, en e2e alleen op de kernflow. Geen mocks
en geen tweede codepad: lokaal namaken is identiteit, niet opslag. Checks die echt naar buiten
schrijven blijven uit CI. Wie de wijziging maakte, draait en beoordeelt de batterij zelf en zet de
uitslag in de release notes.

**Afgedwongen door.** `.github/workflows/ci.yml` (quality en migrations); de e2e en de
controlescripts zijn lokaal en dus afspraak, vastgelegd in de Definition of done in `CLAUDE.md`.

## L-WERK-03 Een afspraak die niet wordt afgedwongen is een wens, en een controle die stil uitvalt is erger dan geen

**Symptoom.** De controle op `.env.example` deed niets, omdat de bestandswandeling op extensie
filterde en dat bestand op `.example` eindigt; intussen stonden daar echte geheimen in, één
`git add -A` van GitHub af. Een `.gitignore` met losse namen dekte `.env.production` niet.

**Oorzaak.** Een controle op een verkeerde selectie meldt niets en lijkt daardoor groen.

**Regel.** Een eigen huisregelscript naast ESLint voor wat ESLint niet ziet (verboden tekens,
kleuren buiten tokens, exports in `"use server"`, database-imports in de client, subquerykolommen,
geheimen in het sjabloon), meeliftend op `pnpm lint`. Een eigen bestandswandeling, zodat ook
ongecommitte bestanden meedoen; regels voor speciale bestanden op reponiveau; door tools
gegenereerde blokken vrijstellen; een verboden teken opbouwen uit zijn codepoint zodat de regel
zichzelf niet raakt. `.gitignore`: `.env*` met `!.env.example`. Een regel uit de agentinstructies
halen zodra lint of een constraint hem afdwingt.

**Afgedwongen door.** `scripts/lint-house-rules.mjs` met `scripts/house-rules/*` (en
`rules.test.mjs`, dat elke regel op een voorbeeld laat afgaan), `.githooks/commit-msg`, `.gitignore`.

## L-WERK-04 Ingericht is niet hetzelfde als werkend

**Symptoom.** Monitoring stond maanden stil omdat er een plaatshoudertekst als geheim in productie
stond. Een Teams-workflow antwoordde 202 terwijl het kanaal leeg bleef. Een lege foutenlijst kon
"niets stuk" of "niets komt aan" betekenen.

**Oorzaak.** Een koppeling die netjes uitgaat bij een ontbrekende sleutel, gaat ook netjes uit bij
een onzinsleutel. Een verlopen token is niet leeg. Een Power Automate-webhook neemt vrijwel elk JSON
aan, ook een kaart die hij niet kan plaatsen.

**Regel.** Een statusscherm per koppeling: stand (aan, ongetest, uit, stuk), ontbrekende variabelen
bij naam en nooit een waarde, vervaldatums, en waar het veilig kan één goedkope echte
proefaanroep. Geheimen op vorm valideren. Per koppeling een proefscript dat één minimale echte
handeling doet, met de controle op de bestemming in plaats van op de console, zonder de hele
wachtrij af te werken.

**Afgedwongen door.** Beheer, Systeem via `lib/integrations/health.ts` en de `HEALTH_PROVIDERS` van
de modules; de proefscripts `pnpm entra:status` (leest), `pnpm mail:test`, `pnpm teams:test` en
`pnpm blob:status` (schrijven één keer echt). Patroon `koppeling-die-netjes-uitstaat`.

## L-WERK-05 Schrijfacties naar buiten via een wachtrij

**Symptoom.** (voorkomen) Een mislukte mail zou een mislukte bedrijfshandeling zijn, en een storing
bij een externe dienst zou het aanmaken in de eigen app blokkeren.

**Oorzaak.** Rechtstreeks versturen koppelt twee dingen die los horen.

**Regel.** Een outbox- of jobrij in dezelfde transactie als de gebeurtenis, met een
idempotentiesleutel; `after()` en een cron versturen. Ontbrekende configuratie laat de rij op
`pending` staan in plaats van te falen. Pogingen tellen, na de grens `failed` met de fout erbij,
opnieuw aan te bieden vanaf een scherm. Een vastloopsignaal draait op een andere cron dan de
koppeling zelf, zodat het ook afgaat als die cron stilvalt. Bundelen per ontvanger bij het
versturen, zodat elke melding zijn eigen sleutel houdt. Liever zichtbaar traag dan onzichtbaar stuk.

**Afgedwongen door.** De unieke index op de sleutel in de tabellen `jobs` en `outbox`, de
modules jobs en messaging, en de vastloopcontrole in de outbox-cron. Patronen
`idempotentie-en-lease` en `outbox-en-berichtencatalogus`.

## L-WERK-06 Dicht falen op beveiliging, zacht falen op diagnose

**Symptoom.** (voorkomen) Een vergeten variabele die een deur openzet, en een diagnosescherm dat
zelf niet laadt op het moment dat er iets stuk is.

**Oorzaak.** Een default die "dan maar door" kiest, kiest bij beveiliging de verkeerde kant. Een
hulpmiddel dat gooit, maakt van één storing twee.

**Regel.** Fail closed: zonder `CRON_SECRET` weigert elke cron, zonder `PRODUCTION_DB_ENDPOINT`
faalt een deploy buiten productie, zonder `AUTH_SECRET` start Auth.js niet, de dev-login zonder
`APP_ENV=local` laat de app niet starten, zonder e-mail geen login. Fail soft: schemastand, thema, statusscherm en
foutrapportage vangen hun eigen fout en zeggen "onbekend" (niet weten is niet achter). Een half
ingerichte koppeling staat uit, niet half aan.

**Afgedwongen door.** De code in `lib/cron/guard.ts`, `scripts/db-deploy.ts`,
`lib/auth/providers/dev-login.ts`, `lib/auth/user-sync.ts`, `lib/db/schema-state.ts`,
`lib/domain/theme-for-request.ts`, `lib/integrations/health.ts`, `lib/monitoring/report.ts`.

## L-WERK-07 Scripts die je zonder angst op productie draait

**Symptoom.** Een opruimfilter op woorden als "test" of "demo" ving ook een echt record. Een
verkeerde branch is de duurste vergissing bij scripts.

**Oorzaak.** Patronen zijn te ruim, en zonder melding vooraf zie je niet waar je zit.

**Regel.** Elke cron is ook een `pnpm task:<naam>`. Elk script print eerst het doel (endpoint).
Ingrijpende scripts tonen standaard alleen het plan en voeren uit met `--apply`. Een expliciete
lijst in plaats van een patroon. Ook scripts schrijven in de audit log en verwijderen zacht. Eén
leesbare regel bij een fout in plaats van een stacktrace, via een wrapper (ook omdat tsx naar
CommonJS compileert en top-level await daar niet werkt). Op Beheer, Systeem beantwoorden of de
database achterloopt op de code: aantal toegepaste migraties tegen het journal.

**Afgedwongen door.** `scripts/lib/run.ts`, `scripts/lib/connection.ts`, `scripts/lib/seed-guard.ts`,
`lib/db/schema-state.ts`; verder afspraak.

## L-WERK-08 Serverfouten melden zonder persoonsgegevens te lekken

**Symptoom.** Twee productie-incidenten lieten niets achter. Toen de melding wel werkte, stond in
de foutmelding wat een gebruiker had getypt.

**Oorzaak.** Zonder haak gaat een serverfout nergens heen. De Drizzle-melding bevat de
queryparameters, een Postgres-detail bevat de sleutelwaarde, en een V8-stack begint met de melding
zelf.

**Regel.** `onRequestError` in `instrumentation.ts` plus één rapportfunctie. Melding én stack
schoonmaken (parameters, `Key (...)=(...)`, mailadressen, verbindingsstrings, tokens) en afkappen.
Rapporteren mag zelf nooit gooien. Met een foutenmonitor: DSN alleen op de server, EU-dataregio,
`release` is de versie, `environment` is `VERCEL_ENV`, drie alarmregels, en een proefmelding die
bewijst dat er iets aankomt en dat de schoonmaak werkt.

**Afgedwongen door.** `lib/monitoring/report.ts` (`scrubMessage`, `reportError`) met zijn test en
`instrumentation.ts`. Het doorsturen is de gereserveerde module monitoring-sentry (patroon
`sentry-envelope`).

## L-WERK-09 Een check die ">= 0" eist, bewijst niets

**Symptoom.** De check op de rechten van de rol van de app was groen, terwijl die rol op productie
nul rijen zag en het inloggen omviel (L-NEON-09).

**Oorzaak.** De bewering "lezen lukt" is ook waar bij nul rijen. Een check die niet zegt wat hij
verwacht te zien, ziet alles als goed.

**Regel.** Eis "meer dan nul" en "gelijk aan wat de eigenaar ziet". Bewijs ook de negatieve kant:
een rol met leesrecht en zonder regel ziet niets. Een check zonder een getal dat fout kan zijn, is
een wens.

**Afgedwongen door.** `scripts/check-grants.ts`, sectie 3 en 4.

## L-WERK-10 Wat als eigenaar draait, test de rechten van productie niet

**Symptoom.** Lokaal en in de e2e werkte alles; productie faalde op een recht dat de rol van de app
miste.

**Oorzaak.** Alles behalve productie verbond als eigenaar, en de eigenaar gaat langs elk recht en
elk slot. Een gat valt dan pas in productie op.

**Regel.** Lokaal en in de e2e als de rol van de app: `pnpm db:app-login` maakt een inlogrol op de
dev-branch en zet `DATABASE_URL_APP` in `.env.local`. Scripts, checks en de fixtures van de e2e
blijven als eigenaar werken, want die doen DDL en zetten testdata klaar. Na elke `vercel env pull`
opnieuw, want die overschrijft `.env.local`.

**Afgedwongen door.** `scripts/db-app-login.ts`; `pnpm doctor` zegt LATER zolang de variabele
ontbreekt; handleiding 07.

## L-WERK-11 "Het werkt" bewijst niet welke rol er verbindt

**Symptoom.** Na het zetten van `DATABASE_URL_APP` op productie leek alles in orde. Dat zegt niets:
een terugval op de eigenaar werkt ook.

**Oorzaak.** De app kiest stil de gewone verbinding als de eigen variabele ontbreekt of leeg is, en
niets op het scherm verraadt welke rol er verbindt.

**Regel.** In de SQL Editor kijken: `select usename, count(*) from pg_stat_activity where usename is
not null group by usename;` moet de inlogrol van de app noemen. Die controle staat in de
handleidingstap, niet alleen in het hoofd van wie het zette.

**Afgedwongen door.** Alleen afspraak: handleiding 04, de controle onder "De rol van de app op
productie".

## L-WERK-12 Een nieuwe pakketversie pas na een week

**Symptoom.** (voorkomen) Een gekaapt npm-pakket draait met jouw sleutels op de laptop en in de CI
voordat iemand het heeft gemerkt.

**Oorzaak.** De npm-wormen van 2025 en 2026 (Shai-Hulud en zijn opvolgers) kaapten honderden
pakketten via gestolen maintainer-accounts en verspreidden zich via `postinstall` en GitHub Actions.
De gekaapte versies waren meestal binnen een dag teruggetrokken; wie de nieuwste versie meteen
installeert, haalt ze precies in die dag binnen.

**Regel.** `minimumReleaseAge: 10080` in `pnpm-workspace.yaml` (een week, ook voor wat indirect
binnenkomt), dezelfde week als de `cooldown` van Dependabot, en `allowBuilds` als de enige lijst
van pakketten die een install-script mogen draaien. Een security-update die je eerder nodig hebt,
zet je tijdelijk in `minimumReleaseAgeExclude`, met de reden erbij, en haal je daarna weer weg.

**Afgedwongen door.** `pnpm-workspace.yaml` (`minimumReleaseAge`, `allowBuilds`),
`.github/dependabot.yml` (`cooldown`), `pnpm install --frozen-lockfile` in de CI.

## L-WERK-13 Een test met één vaste datum bewijst niets over de andere dagen van de week

**Symptoom.** Een nachtelijke ronde gooide op elke dag behalve maandag: ze bood een week aan die geen
maandag was, en een check in de database weigerde die. De check die deze ronde bewaakte, was al die
tijd groen.

**Oorzaak.** De check gebruikte als "vandaag" een vaste datum, en die was een maandag.

**Regel.** Wat van de dag afhangt, toets je op meer dan één weekdag. Een vaste datum is één geval,
geen bewijs over de andere zes.

**Afgedwongen door.** Alleen afspraak. Zie ook L-WERK-09: een check die niet fout kan gaan, bewijst
niets.

## L-WERK-14 Rondes die niets van elkaar nodig hebben, krijgen elk hun eigen opvang

**Symptoom.** Een nachtelijke route draaide acht rondes achter elkaar. De tweede gooide, en de zes
erna draaiden niet: geen herinneringen, geen drempelmeldingen. Dat duurde dagen, en niemand miste
een melding die niet kwam.

**Oorzaak.** De rondes stonden achter elkaar zonder opvang per ronde, dus de eerste fout stopte de
rest. De opruimtaak van het template deed hetzelfde: de eerste stap die gooide, stopte de volgende.

**Regel.** Elke ronde is een eigen stap. Een fout wordt gevangen en gemeld met de naam van de stap,
en de volgende stap draait. Het antwoord noemt de mislukte stappen en heeft dan status 500, zodat de
cron bij de host als mislukt staat: opvangen is niet verzwijgen. Alleen voor stappen die niets van
elkaar nodig hebben. Waar een belofte uit de privacyverklaring aan hangt (een bewaartermijn), krijgt
een eigen stap: die mag niet stranden op een fout bij het opruimen van iets anders.

**Afgedwongen door.** `runSteps` en `stepsResponse` in `lib/cron/steps.ts` met `steps.test.ts`.
`runPrune` in `lib/tasks/prune.ts` loopt erop: `/api/cron/prune` antwoordt 500 als er een stap
mislukte, en `pnpm task:prune` eindigt dan met exitcode 1. Patroon `cronroute`.

## L-WERK-15 Een foutmelding zonder oorzaak kost een onderzoek; stuur de naam van de check mee, nooit de rij

**Symptoom.** De foutenmonitor meldde een fout in een server action. De melding zei wat er misging
en niet waarom: de oorzaak was een check in de database, en die zat in `error.cause`, die niet
meeging. Dat kostte een onderzoek, en het bleef een vermoeden.

**Oorzaak.** Alleen de buitenste fout werd gemeld. Bij een databasefout staat de reden in de keten
van oorzaken (L-DRZ-16).

**Regel.** Loop de keten van oorzaken af, hoogstens vijf diep, en stuur labels mee: de code, en bij
een databasefout de naam van de check of index, de tabel en de kolom. Nooit `message` of `detail`
van de oorzaak: Postgres zet daar de inhoud van de rij in. Een waarde gaat alleen mee als hij
eruitziet als een code (`^[A-Z0-9_]{2,40}$`) of als een naam uit het schema (`^[a-z0-9_]{1,63}$`).
De prijs: de grens ligt in die twee patronen, en die moeten streng blijven.

**Afgedwongen door.** `causeTags` in `lib/monitoring/report.ts` (`cause_code`, `cause_constraint`,
`cause_table`, `cause_column`) met de test in `report.test.ts`; de regel in de console draagt de
labels. Zie L-WERK-08 voor het schoonmaken van de melding zelf.

## L-WERK-16 Een melding die elke nacht komt, wordt genegeerd

**Symptoom.** Een bewaker meldde elke nacht iets over werk dat alleen overdag draait.

**Oorzaak.** De bewaker telde de klok rond. Een melding die elke nacht komt, leert iedereen haar te
negeren.

**Regel.** Een bewaker telt wat alleen overdag draait, alleen overdag. Stel bij elke nieuwe bewaker
de vraag wanneer het werk hoort stil te staan, en of hij dan zwijgt.

**Afgedwongen door.** Alleen afspraak: de review van elke nieuwe bewaker.

## L-WERK-17 Een doorlichting vindt fouten in wat er is; een checklist vindt wat er niet is

**Symptoom.** Een project dat twee keer was doorgelicht, haalde een checklist toch niet op zeven
punten: geen back-up buiten de leverancier met een geprobeerde terugzet, geen beperking op land of
adres, geen plafond op de sleutel van het model, geen noodstop, geen logboek van wie wat bekeek,
geen uitloggen per persoon, en één database voor alles.

**Oorzaak.** Een doorlichting zoekt fouten in wat er is. Wat er niet is, heeft geen code om te lezen
en geen route om aan te vallen.

**Regel.** Naast de doorlichting een checklist, met bij elk punt of je het bouwt (B), instelt bij een
leverancier (I) of afspreekt (A), en in welke ronde. Een punt dat niemand bouwt en niemand instelt,
bestaat alleen op papier. De lijst heeft een eigenaar: zonder is het na een maand een lijst vinkjes
die niemand gelooft.

**Afgedwongen door.** Het template zet de lijst klaar als `docs/veiligheid.md` (een seed, besluit
D23), met het patroon `veiligheidschecklist` als uitleg. Dat hij wordt nagelopen is afspraak: geen
controle kijkt of de stand klopt.

## L-WERK-18 Op een laptop staat alleen de dev-branch

**Symptoom.** Bij een doorlichting van een eerder project stonden op een laptop een directe
verbinding met productie, het geheim van de tenant en vier andere sleutels. Niets daarvan liet een
spoor na in een logboek.

**Oorzaak.** `vercel env pull` haalt wat er voor Development staat, en wie één keer iets op
productie moest nakijken, plakte de string erbij en vergat hem weer.

**Regel.** Op een laptop staan alleen de verbinding met de eigen dev-branch en lokale vlaggen. Voor
één vraag aan productie zet je de verbinding op dat moment in een tijdelijk bestand, en haal je hem
daarna meteen weg. Een geheim dat er toch stond, roteer je (L-NEON-15).

**Afgedwongen door.** `pnpm db:seed` en de scripts weigeren het productie-endpoint
(`scripts/lib/seed-guard.ts`, `scripts/lib/production-guard.ts`). Wat er verder in `.env.local`
staat, ziet geen controle: alleen afspraak, en een regel in `docs/handleiding/00-checklist.md`.

## L-WERK-19 Eerst de bekende gaten beslissen, dan nieuwe zoeken

**Symptoom.** (voorkomen) Een beveiligingsronde levert een rapport met nieuwe bevindingen op, terwijl
de punten uit de vorige ronde en uit de eigen lijst nog open staan. Het rapport ligt er, de lijst is
langer, en het voelt alsof er aan veiligheid is gewerkt.

**Oorzaak.** Zoeken voelt als werk aan veiligheid, beslissen niet. Maar een ronde die nieuwe gaten
vindt naast bekende die open staan, geeft schijnveiligheid: het risico is even groot, en wat er echt
toe doet, zakt weg tussen de rest.

**Regel.** Vóór een ronde heeft elk open punt een besluit: dichten met een datum, of aanvaarden met
de reden en door wie. Een ronde begint met de vorige: wat open stond, wordt opnieuw getoetst, en wat
besloten is, wordt niet opnieuw als nieuw gemeld.

**Afgedwongen door.** Alleen afspraak: een regel in `docs/veiligheid.md` onder Sporen en toezicht, en
de rubrieken Hertesten en Bekend en besloten in `docs/dreigingsmodel.md`.

## L-WERK-20 Een norm heeft een editie: kijk welke geldt voordat je ernaar verwijst

**Symptoom.** De opzet voor een beveiligingsronde in een eerder project verwees naar de lijst van
OWASP voor webapplicaties in de editie van 2021, terwijl die van 2025 al gold: het vervalsen van
verzoeken aan de serverkant was opgegaan in A01, en er waren twee categorieën bij. De lijst voor
taalmodellen kreeg een nieuwe editie met een andere volgorde, zodat hetzelfde nummer een ander risico
werd.

**Oorzaak.** Een nummer als A03 of LLM05 zegt niets zonder het jaar. Wie een rapport van vorig jaar
naast dat van dit jaar legt, vergelijkt dan twee verschillende risico's onder één nummer.

**Regel.** Noem bij elke verwijzing de editie (`A01:2025`), en schrijf de naam van het risico erbij,
niet alleen het nummer. Kijk aan het begin van een ronde bij de bron welke editie geldt, en noteer
de datum waarop je keek.

**Afgedwongen door.** Alleen afspraak: de invulregels en de kolom Kaders in `docs/dreigingsmodel.md`
vragen om de editie en de naam.

## L-WERK-21 Een test van het template leest alleen wat een update bijwerkt

**Symptoom.** Een project dat in oktober uit het template kwam, werd bijgewerkt naar de nieuwste
versie. Typecheck, lint en build werden groen, maar twee tests van de generatoren bleven rood, en dat
waren bestanden van het template die het project niet mag aanpassen.

**Oorzaak.** De tests lazen de voorbeeldconfiguraties in `examples/`. Die map staat niet in het
manifest: een project heeft hem alleen omdat "Use this template" de hele repo kopieert, en een update
werkt hem nooit bij. In het template kreeg het voorbeeld er een module bij, in het project niet. De
updatetest zag het niet, want die werkt een project van de huidige versie bij naar een kleine
wijziging daarvan, nooit van een versie van weken terug.

In v1.14.2 gebeurde het opnieuw, met een test die er al voor deze les was. `template/cli/report-back.test.ts`
kopieerde `docs/SPEC.md` en `RELEASE-NOTES.md` uit de werkmap. In een echt project staan daar eigen
besluiten, en de test verwachtte twee punten en vond er tientallen. De regel hieronder stond er al,
maar alleen als afspraak, en niets toetste de tests die er eerder waren.

**Regel.** Een test van het template die in een project meedraait, leest alleen bestanden die een
update ook bijwerkt. Gaat een bewering over iets dat alleen in de repo van het template klopt, dan
draait ze alleen daar, achter dezelfde poort als de zelftest (de standaardconfiguratie). Heeft een
test een bestand van het project nodig, zoals de SPEC, de lessen of de release notes, dan schrijft
hij zijn eigen versie in een nagemaakt project. Proef een grote sprong vóór een training één keer
van de oudste versie die deelnemers hebben, op een project met eigen inhoud.

**Afgedwongen door.** De poort `onTemplateRoot` in `template/generators/generators.test.ts` en
`template/lib/config.test.ts`, en `onDefaultConfig` in `template/self.test.ts`. Sinds v1.14.3 draait
`template/ci/golden.mjs` bij een eigen configuratie `pnpm test` op een project met een eigen besluit,
een eigen les en een punt onder Voor het template: een test die een van die drie uit de werkmap
leest, wordt daar rood. Voor andere bestanden van het project alleen afspraak.

## L-WERK-22 Een controle op advies die rood is, ziet niemand

**Symptoom.** De statische analyse stond drie versies lang rood, van v1.12.0 tot v1.14.0, met zeven
bevindingen. Het viel pas op in de pull request naar `main`, waar de check als rood in de lijst
stond. In de lijst van runs was elke run groen.

**Oorzaak.** De job stond op `continue-on-error`, als advies tot iemand de eerste uitkomst had
nagekeken. Een job die zo faalt, laat de run groen, en wie na een push naar de run kijkt, ziet
groen. In v1.12.0 kwam er een set regels bij (de OWASP Top 10), en die bracht de bevindingen mee.
Niemand las ze, want niets dwong dat.

**Regel.** Een controle is een poort of hij is er niet. Moet een nieuwe scanner of een nieuwe set
regels eerst op advies, kijk dan de eerste run in dezelfde ronde na en zet hem daarna op poort. Lukt
dat niet in die ronde, zet dan een datum in de ROADMAP. Na een push kijk je per job naar de uitkomst,
niet alleen naar die van de run.

**Afgedwongen door.** De job Statische analyse in `.github/workflows/ci.yml` is sinds v1.14.1 een
poort (besluit D35). Voor een nieuwe controle alleen afspraak.

## L-WERK-23 Een test met een vlag die de gebruiker niet meegeeft, loopt een andere weg

**Symptoom.** De updatetest was bij elke versie groen. Bij de eerste update van een echt project
van dag 1 weigerde `pnpm template:update` toch: de werkmap had wijzigingen die nog niet gecommit
waren. Claude had net de regel `template.source` in `project.config.json` gezet, zoals de opdracht
vroeg, en mocht niet committen.

**Oorzaak.** De updatetest draaide de update met `--allow-dirty`, omdat hij zelf een bestand
wijzigt om het overslaan te bewijzen. Daarmee sloeg hij de controle op de werkmap over, en die
controle was nu juist de stap waarop het echte project struikelde. Een project van vóór de regel
`source` moet hem eerst zetten, en dat is altijd een wijziging die nog niet gecommit is.

**Regel.** Geeft een test een vlag mee die de gebruiker niet meegeeft, dan bewijst hij een andere
weg. Draai de weg van de gebruiker minstens één keer zonder die vlag, met de stappen die de
handleiding of de opdracht ervoor zet. Een generale repetitie op een project van een oudere versie
hoort daarbij, met de opdracht letterlijk zoals de gebruiker hem krijgt.

**Afgedwongen door.** Stap 7 van `template/ci/update-test.mjs` draait apply zonder `--allow-dirty`
met alleen een nieuwe bron, en met een wijziging erbij (v1.14.2).

## L-WERK-24 "Use this template" kopieert ook wat alleen voor de templaterepo is

**Symptoom.** In een project uit het template faalde bij elke push een workflow die "Template"
heette, met de gouden test. De eigenaar kreeg er bij elke push een rode mail van. Bovenin het
bestand stond "komt niet in een project".

**Oorzaak.** Dat klopte alleen voor `pnpm template:update`: die werkt bij wat in het manifest staat.
"Use this template" op GitHub kopieert de hele repo, ook `.github/workflows/template-ci.yml`, dat
alleen in de templaterepo hoort te draaien. Het stond als los punt op een lijst, maar niemand zag
de mails, want die gingen naar de projecten.

**Regel.** Een bestand dat alleen in de templaterepo hoort, heeft twee sloten: het doet niets in een
repo die zelf geen template is, en `template:apply` haalt het in een project weg. "Staat niet in het
manifest" is geen slot.

**Afgedwongen door.** De voorwaarde `if: github.event.repository.is_template` op elke job van
`template-ci.yml`, `TEMPLATE_REPO_ONLY` in `template/lib/apply.ts`, en stap 6 van de gouden test
(v1.15.0).

## L-WERK-25 Een template dat zichzelf alleen als klein en schoon project test, mist wat een echt project doet

**Symptoom.** Een project dat maanden op het template draaide, meldde zes punten tegelijk. `pnpm test`
werd rood zodra het project een bestand overnam. De typecheck stopte in de CI met "JavaScript heap out
of memory". Een overgenomen `proxy.ts` miste een latere reparatie van de CSP, en geen controle zag
het. Alles was groen in de templaterepo en in de gouden test.

**Oorzaak.** De gouden test bouwt een vers project: geen overgenomen bestand, geen eigen migraties,
geen grootte, geen geschiedenis. Elke aanname die alleen daar klopt, blijft onzichtbaar tot een echt
project ertegenaan loopt. De zelftest eiste de kop `template-owned` op een bestand dat het project
met `pnpm template:adopt` had overgenomen, en dat is precies de afgesproken uitweg.

**Regel.** De gouden test heeft een stap waarin het project afwijkt zoals een echt project afwijkt:
een overgenomen bestand, een overgenomen gegenereerd bestand met een eigen regel, een werkmap van
Claude Code met kapotte code erin. Elke uitweg die de documentatie noemt (`template:adopt`,
`template.skipDependencies`), draait daar mee met `pnpm test` en `pnpm lint`. En wat een controle
belooft, toets je op het antwoord van de server en niet op de instelling: de CSP staat op de
pagina of hij staat er niet.

**Afgedwongen door.** Stap 3b van `template/ci/golden.mjs`, de stappen 6b en 6c van
`template/ci/update-test.mjs`, en rubriek 4 van `pnpm check:public` (v1.15.1).

## L-WERK-26 Een map met kopieën van de repo moet uit elke controle, en dat zijn er meer dan je denkt

**Symptoom.** Na een sessie waarin Claude Code in een eigen werkmap had gewerkt
(`.claude/worktrees/`), waren lint, de unittests en de typecheck rood op bestanden die niemand had
aangeraakt, en duurde alles twee keer zo lang.

**Oorzaak.** Zo'n werkmap is een volledige kopie van de repo, vaak van een oudere stand. ESLint,
vitest, `tsc`, de huisregels, de geheimenscan en de eigen lopers van het template kennen elk hun
eigen lijst van mappen om over te slaan, en geen van die lijsten kende deze map. De lijst van vitest
vervangt bovendien de standaardlijst, dus ook `node_modules` op een diepere laag telde mee.

**Regel.** Komt er een map bij die kopieën van code bevat (een werkmap, de uitvoer van een build, een
rapport), dan loop je alle lopers langs: `eslint.config.mjs`, `vitest.config.mts`, `tsconfig.json`,
`scripts/house-rules/files.mjs`, `.secretlintignore`, `.gitignore`, `template/lib/files.ts` en
`template/ci/check-template.mjs`. Een project dat een eigen map wil uitsluiten, kan dat nu alleen
door zo'n bestand over te nemen.

**Afgedwongen door.** Stap 3b van `template/ci/golden.mjs` zet een werkmap neer met een falende
test, een typefout, een `any` en een verboden streepje, en draait daarna de hele batterij (v1.15.1).

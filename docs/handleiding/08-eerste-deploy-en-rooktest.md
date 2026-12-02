<!-- template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. -->
# 08. De eerste deploy en de rooktest

**Wat het is.** De eerste keer dat de tool met database en inlog op productie staat, en de controle
die je na elke deploy doet. **Tijd:** een kwartier.

**Doe dit na** 06 en 07. **Daarna kun je** collega's uitnodigen en het bouwen beginnen.

## Nodig

| Nodig | Waarom | Heb je dat |
|---|---|---|
| Alle variabelen van de kern en je inlogmethode in Vercel (06) | De build draait `pnpm db:deploy` en de inlog moet werken | |
| `pnpm db:roundtrip` groen op `dev` (07) | Dezelfde migraties gaan nu naar productie | |
| Een rol voor jezelf (05 of 05b) | Anders kun je wel inloggen maar niets zien | |

## Stappen

1. Merge je branch met de configuratie, het projectplan en `template.lock.json` naar `main` via een pull
   request met groene CI.
   **Controle:** Vercel start een productiedeploy; in de build-log staat `pnpm db:deploy` met de
   regel "Basisgegevens" en de naam van je organisatie eronder (de build zet die zelf neer), en met de
   migraties die hij draaide.
2. Open het productieadres. Het inlogscherm toont het merk en de knoppen, en bewust geen versie: dit
   scherm is publiek, en een versienummer is een vingerafdruk (besluit D36).
   **Controle:** het inlogscherm laadt; de versie zie je bij stap 3, na het inloggen.
3. Log in. Met Microsoft: via de knop. Met wachtwoord: maak eerst je account aan op de
   productiedatabase, precies zoals 05b, stap 1 het beschrijft (het tijdelijke bestand
   `.env.eerste-account`, dat je daarna weggooit), en doorloop daar stap 2 en 3.
   **Controle:** de rail toont je naam, je rol en de versie; Beheer staat erin.
4. **Beheer, Systeem**: versie, bij Omgeving "productie", databaseschema groen, koppelingen met hun
   stand.
   **Controle:** niets rood. Wat "uit" staat, is wat je nog niet hebt ingericht.
5. Vanaf je laptop, op de commit die je uitrolde: `pnpm smoke:prod`. Het script logt niet in, kent
   geen geheim en raakt geen rij; het kijkt als een onbekende bezoeker.
   **Controle:** groen: het inlogscherm geeft 200 zonder versie, de uitrol bevat de commit van je
   werkkopie, pagina's achter de sessie sturen door naar het inlogscherm, elke cronroute uit `vercel.json` geeft 404 zonder token, `robots.txt` en
   `security.txt` staan er, en de security headers staan.
6. Zet in **Settings, Cron Jobs** van Vercel of de crons uit `vercel.json` er staan.
   **Controle:** elke cron staat er met zijn rooster; op Hobby hoogstens dagelijks.

## Waarom zo

De build migreert de database waar hij op uitkomt en zet daarna de basisgegevens neer (de organisatie
uit je configuratie; zonder die rij kan niemand inloggen en is er geen eerste account te maken), en
daarom is de eerste deploy het moment waarop alles bij elkaar komt: variabelen, migraties, inlog. De rooktest is er omdat een deploy kan slagen en
toch de verkeerde versie tonen (een cache, een oude build), en omdat je wilt weten dat wat achter de
sessie hoort ook dicht is.

## Beveiliging

- De rooktest controleert dat de cronroutes dicht zijn en de headers staan; dat is de buitenkant.
  De binnenkant bewijzen de checks en de e2e vóór de deploy, op `dev`.
- De verbindingsstring van productie staat alleen even op je laptop, in `.env.eerste-account` (05b,
  stap 1). Gooi dat bestand meteen daarna weg.

## Kosten

Elke deploy is een bouwminuut bij Vercel en wekt de productiedatabase. Binnen het plan. Stand van
oktober 2026.

## Zo zie je dat het goed staat

- `pnpm smoke:prod` groen, Beheer, Systeem groen, en de versie in de rail is die van `main`.

## Als het misgaat

| Wat je ziet | Wat er aan de hand is |
|---|---|
| De build faalt op `pnpm db:deploy` | Een variabele ontbreekt (06) of een migratie faalt: de log zegt welke; test hem met `pnpm db:roundtrip` op `dev` |
| De rooktest zegt dat de uitrol je commit nog niet bevat | De deploy is nog bezig, of je werkkopie loopt vooruit op wat er draait; wacht en draai hem opnieuw |
| De rooktest zegt dat de uitrol `local` draagt | Vercel geeft `VERCEL_GIT_COMMIT_SHA` niet door: zet bij de omgevingsvariabelen 'Automatically expose System Environment Variables' aan en rol opnieuw uit |
| Inloggen geeft een fout van Microsoft | De redirect-URI van productie ontbreekt (05) |
| `pnpm smoke:prod` zegt dat een cronroute 200 geeft zonder token | `CRON_SECRET` ontbreekt in Production, of de route mist `requireCron`; dat is een fout die je meteen oplost |
| Alles groen, maar een collega komt er niet in | Geen rol toegewezen (11) of niet uitgenodigd (05b) |

## Vul in

Noteer dit in `docs/inrichting.md`, niet in dit bestand (zie `00-checklist.md`).

| Wat | Waarde |
|---|---|
| Datum van de eerste deploy | |
| Versie | |
| Uitslag rooktest | |

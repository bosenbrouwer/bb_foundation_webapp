<!-- template-owned (module core). Wordt overschreven door pnpm template:update; wijzig dit bestand niet. -->
# 12. Kennis delen met het template

**Wat het is.** Wat je in dit project bouwt en leert, gaat terug naar het template, zodat het
volgende project het niet opnieuw hoeft uit te vinden en een goed onderdeel een module voor iedereen
kan worden. Dat gaat met een app op GitHub die je één keer op je repo zet; daarna gaat het vanzelf.
**Tijd:** vijf minuten, één keer.

**Doe dit** bij de start van je project, of nu als het al loopt. **Daarna** krijg je verbeteringen
met een volgende `pnpm template:update`, en een seintje als de beheerder van het template in je
project iets ziet dat beter of veiliger kan.

## Nodig

| Nodig | Waarom | Heb je dat |
|---|---|---|
| Je project op GitHub | De app leest daar | |
| Eigenaar van het account of de organisatie van de repo | Alleen die mag een app installeren | |
| Template 1.15.0 of hoger | Voor `pnpm template:sharing` en `.sharingignore` | |

## Stappen

1. Draai `pnpm template:sharing`. Hij laat zien wat de app zou ophalen en wat niet; er gaat niets
   weg.
   **Controle:** onder "Wat de app voor kennisdeling ophaalt" staan je eigen mappen, onder "Niet
   mee" wat eruit blijft.
2. Mag iets niet mee, zoals code die van een klant is of testgevallen uit echte gegevens? Zet het
   pad in `.sharingignore` in de wortel, zoals in `.gitignore`, en draai stap 1 opnieuw.
   **Controle:** het pad telt nu mee onder "via .sharingignore".
3. Meldt stap 1 een geheim, haal het dan uit de code, zet het in `.env.local` en trek de sleutel in
   bij de dienst die hem uitgaf. Hij staat ook in je git-geschiedenis, dus intrekken is nodig, ook
   zonder app.
4. Commit en push zoals altijd.
5. Installeer de app. Open de link die `pnpm template:sharing` onderaan noemt, klik **Install**,
   kies je account, kies **Only select repositories**, kies de repo van dit project en klik
   **Install**.
   **Controle:** de pagina van de installatie noemt **Read access to code and metadata** op 1
   repository.

## Wat meegaat en wat niet

| Gaat mee | Gaat niet mee |
|---|---|
| Bestanden die het template niet kent: je eigen code | Bestanden van het template die je niet veranderde |
| Seeds die je invulde: `docs/SPEC.md`, het schema, de acties, de labels | Seeds die nog zijn zoals het template ze neerzette |
| Bestanden van het template die je veranderde of overnam | Lockfiles, `examples/`, de migraties van het template |
| `docs/lessen-project.md`, `RELEASE-NOTES.md`, `CLAUDE.md`, `package.json` | `docs/bronnen/`, alleen geteld |
| | Alles uit `.sharingignore`, alleen geteld |
| | Binaire bestanden, bestanden boven 1 MB |
| | Een bestand dat een geheim lijkt te bevatten |
| | Alles wat git niet volgt, zoals `.env.local` |

In de kopie worden e-mailadressen, Nederlandse telefoonnummers en IBAN's vervangen door
`[verwijderd]`. Namen herkent de scan niet: testgegevens uit echte gegevens horen in
`.sharingignore`, of beter nog nergens.

## Wat de app wel en niet doet

- Hij leest alleen, en alleen de repo's die je kiest. Hij kan niets veranderen of pushen.
- Hij leest elke nacht de laatste commit van je hoofdbranch. Een branch die nog niet is
  samengevoegd, ziet hij niet.
- Hij voert je code nooit uit.
- De kopie staat in een afgeschermde repo van de beheerder van het template. Andere deelnemers zien
  hem niet.

## Wat er daarna gebeurt

Bij het begin van elke nieuwe versie van het template loopt de beheerder langs wat binnenkwam. Per
onderdeel: het template had het al, het komt in de volgende versie, het wordt een module in de
catalogus, of het blijft van jou. Wat overgaat, wordt in eigen woorden herschreven, zonder namen.
Ziet de beheerder in je project iets dat beter of veiliger kan, dan hoor je dat.

## Stoppen

Haal de app weg: op GitHub onder je profiel, **Settings**, **Applications**, tabblad **Installed
GitHub Apps**, bij de app **Configure**. Haal daar je repo uit de lijst, of kies **Uninstall**. Er
komt dan niets meer bij; wat al is opgehaald, blijft bij de beheerder, tenzij je vraagt het weg te
halen.

## Beveiliging

- Een geheim in git is een lek, met of zonder app. De app neemt zo'n bestand niet mee, en
  `pnpm template:sharing` geeft dan exitcode 1.
- `docs/bronnen/` gaat nooit mee, ook niet zonder regel in `.sharingignore`.
- De app vraagt alleen Contents en Metadata, beide alleen lezen. Vraagt hij bij het installeren meer,
  installeer hem dan niet en meld het aan de beheerder van het template.

## Kosten

Geen.

## Zo zie je dat het goed staat

- `pnpm template:sharing` geeft exitcode 0 en noemt wat je verwacht.
- Onder **Settings**, **Applications**, **Installed GitHub Apps** staat de app, met je repo erbij.

## Als het misgaat

| Wat je ziet | Wat er aan de hand is |
|---|---|
| "Een bestand in git lijkt een geheim te bevatten" | Haal het uit de code, zet het in `.env.local` en trek de sleutel in; hij staat ook in je git-geschiedenis |
| De app staat erop, maar er lijkt niets te gebeuren | Hij leest 's nachts en alleen je hoofdbranch; push daarheen |
| "Dit is geen git-repo" | Draai de opdracht in de wortel van je project |
| `pnpm template:sharing` bestaat niet | Je template is ouder dan 1.15.0; werk het eerst bij |
| `pnpm template:report-back --send` verstuurt niets meer | Klopt: versturen is vervangen door de app (besluit D37) |
| **Install** ontbreekt, of je kunt je repo niet kiezen | Alleen de eigenaar van het account of de organisatie mag een app installeren; vraag het die persoon |

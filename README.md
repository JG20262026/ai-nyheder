# AI-nyhedsdashboard

Lokalt dashboard til redaktionen. Det har tre dele:

- **Banner:** de seneste nyheder fra danske medier.
- **AI i Danmark / AI i verden:** tætte nyhedsstrømme med én linje per nyhed: tid, overskrift og medieforkortelse. Nyeste står øverst.
- Nyheder fra den seneste time har gul baggrund.

## Start
Dobbeltklik på `start.command`. Dashboardet åbner på http://localhost:8787.
Luk Terminal-vinduet, når du vil stoppe programmet.
Første gang kan macOS spørge, om du vil åbne filen. Højreklik, og vælg **Åbn**.

Alternativt i Terminal: `node server.js` (kræver Node.js 18+).

## Sådan virker det
- Programmet henter mediernes RSS-feeds fra din egen computer, højst hvert 10. minut.
- Siden opdaterer sig selv hvert 5. minut. Knappen **Opdatér nu** henter med det samme.
- **AI-filter:** "AI" skal stå med store bogstaver som et selvstændigt ord i overskrift eller resumé. Filteret fanger "AI-lov" og "AI'en", men ikke "MAIL", "Kai" eller "AIDS".
- Banneret viser alle danske nyheder fra de sidste 24 timer, og det kan sættes på pause.
- **Kilder:** linjen under overskriften viser, hvilke medier der blev hentet, og hvilke der fejlede. Et medie uden feed eller med blokering vises som fejl. Det bliver ikke stille udeladt.

## Tilføj eller fjern medier
Redigér `feeds.json`, og genstart programmet.

## Test
`node --test test/test.js` tester filter og feed-læsning med syntetiske data.
`node tools/e2e-test.js` tester hele kæden med en lokal testkilde og en død kilde.

## Begrænsninger
- Feed-adresserne er ikke verificeret mod de rigtige medier endnu. Kildelisten i dashboardet viser, hvilke der virker.
- Nogle medier har ikke et offentligt RSS-feed. Dem kan programmet ikke hente.
- Programmet kører kun på din egen computer (127.0.0.1). Andre kan ikke åbne det.

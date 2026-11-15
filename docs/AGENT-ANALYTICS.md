# Týdenní analytika Lukáš AI

Implementace ověřena 15. 11. 2026. Web: `https://lukasdrsticka-ai-and-foto.com`, repozitář: `Lukedaca/Luk-Dr-ti-ka-web-Foto-a-AI`, Netlify site: `ad978662-1d7a-4056-8975-83934bd5ef15`.

## Tok dat

Widget → `POST /api/track` → kontrola původu, limitu a allowlistu → Netlify Blobs `agent-analytics` → `agent-weekly-digest` → Resend → správce.

Téma určuje pravidlový klasifikátor v prohlížeči. Ukládá se pouze typ události, volitelný kód z pevného seznamu, známá veřejná stránka bez parametrů a serverový UTC čas. Text dotazu ani odpovědi, kontakt, IP, User-Agent a ID návštěvníka do záznamu nepatří. Neznámá cesta se změní na `/`. Analytika nepřidává cookies ani zápisy do prohlížečového úložiště; její požadavky používají `credentials: omit`. Hosting a samostatná bezpečnostní vrstva mají vlastní síťové logy; IP se používá krátkodobě pro rate limit.

## Význam čísel

| Metrika | Kdy vzniká |
|---|---|
| Konverzace | První zpráva návštěvníka v otevřené stránce |
| Zprávy | Každá přijatá zpráva ve widgetu, včetně lokálních odpovědí a hlasových příkazů |
| Témata | Pouze povolený kód, bez přitakání a poděkování |
| Prohlídky | Spuštění, nikoli dokončení prohlídky |
| Poptávky a žádosti | Netlify Forms vrátí úspěšný HTTP stav pro akci agenta |
| Chyby | Limit zpráv nebo nedokončená odpověď s online/offline stavem prohlížeče |

Úspěšný formulář není potvrzená zakázka ani rezervace v kalendáři. Rozlišuje se poptávka, zpětný kontakt, newsletter, žádost o konzultaci a projektový brief. Selhaný HTTP požadavek se nepočítá jako odeslaná žádost.

Nejde o unikátní lidi. Obnovení stránky může začít další konverzaci. Blokátory, rate limit nebo výpadek sítě mohou snížit doručené počty; endpoint není zdroj auditovaných obchodních čísel.

## Plán a konfigurace

Cron `0 5 * * 1`: pondělí 05:00 UTC (Praha 6:00/7:00 podle sezony), pouze publikovaná produkce. Funkce čte sedm předchozích dokončených UTC dnů; při pravidelném běhu pondělí až neděli. Ruční běh čte sedm dnů před aktuálním UTC dnem a může přehled poslat opakovaně.

Proměnné se nastavují v Netlify pro Functions a produkční kontext, nikoli v repozitáři:

| Proměnná | Účel |
|---|---|
| `AGENT_DIGEST_RESEND_API_KEY` | Klíč Resend pro report |
| `AGENT_DIGEST_TO` | Příjemci oddělení čárkou |
| `AGENT_DIGEST_FROM` | Povolená odesílací adresa |

Pokud samostatný klíč Resend není nastaven, zůstává původní fallback přes `_lib/alert-sender.mjs`: `GMAIL_APP_PASSWORD` a volitelné `GMAIL_USER`, příjemce `ALERT_EMAIL` nebo adresa správce dle tohoto modulu. Bez dostupného odesílání skončí digest stavem 503. Bezpečnostní upozornění tímto vydáním nemění svůj transport.

## Úložiště a spolehlivost

Události se ukládají jednotlivě pod UTC dnem. Selhání zápisu neblokuje chat. Chyba čtení zastaví e-mail místo nepravdivého přehledu s nulami. Chyba e-mailu vrátí 503; úspěch 200. Přehled obsahuje čísla a pevné popisky, bez přepisů konverzací.

Události nemají automatické TTL ani cleanup; odeslání přehledu je nemaže. Historie v Blobs i doručené e-maily vyžadují samostatnou správu retence.

## Ověření a údržba

`npm test` spouští testy klasifikace, allowlistu, agregace, souvislých týdenních období, widgetového měření, skutečné funkce odesílající formulář, track endpointu a chování digestu při výpadku dat i pošty. Síť, úložiště a pošta mají v integračních testech náhrady; úspěch testů nedokazuje produkční doručení. `npm run build` sestaví veřejné assety. Logy a autentizované Run now jsou v Netlify Functions → `agent-weekly-digest`; veřejný návštěvník e-mail přes URL nespustí.

Nové veřejné stránky doplňte do `PUBLIC_PAGES` v `src/lib/agent-analytics.mjs`. Veřejná informace návštěvníkům je v `/privacy.html`.

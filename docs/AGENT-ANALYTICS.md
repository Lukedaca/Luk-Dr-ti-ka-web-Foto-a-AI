# Týdenní analytika Lukáš AI

Stav produkčního nasazení ověřen 20. 11. 2026.

## Tok dat

Widget posílá provozní kódy přímo na `https://delivery.framemind.cz/v1/events/personal-web/personal`. Téma vybírá pravidlový klasifikátor v prohlížeči. V PostgreSQL se uchovávají denní součty podle typu události a volitelného kódu z pevného seznamu. Statistika neukládá jednotlivé události, texty konverzací, kontakty, IP, navštívené stránky ani identifikátory návštěvníků.

## Význam čísel

| Metrika | Kdy vzniká |
|---|---|
| Konverzace | První zpráva návštěvníka v otevřené stránce |
| Zprávy | Každá přijatá zpráva ve widgetu, včetně lokálních odpovědí a hlasových příkazů |
| Témata | Pouze povolený kód, bez přitakání a poděkování |
| Prohlídky | Spuštění, nikoli dokončení prohlídky |
| Poptávky a žádosti | Netlify Forms vrátí úspěšný HTTP stav pro akci agenta |
| Chyby | Limit zpráv nebo nedokončená odpověď s online/offline stavem prohlížeče |

Metriky jsou provozní součty. Obnovení stránky nebo reset historie může založit další konverzaci. Výpadek sítě nebo blokování požadavku se může projevit nižšími počty.

## Přehled a retence

Vlastní služba sestavuje jeden přehled za sedm dokončených UTC dnů. Plán začíná v pondělí v 05:00 UTC. Stalwart doručuje přehled do vlastní schránky správce. Retence denních součtů je 90 dní.

Widget používá `OWN_ANALYTICS_ENDPOINT` ze `src/lib/agent-analytics.mjs`. Netlify Forms dále zpracovává kontaktní formuláře i potvrzené poptávky z widgetu. Původní Netlify digest vrací 410 a není plánovaný. Bezpečnostní upozornění mají samostatnou funkci.

Produkční konfiguraci plánovače, frontu a doručování popisuje [FrameMind Solution](https://github.com/Lukedaca/framemind-solution/tree/main/services/delivery).

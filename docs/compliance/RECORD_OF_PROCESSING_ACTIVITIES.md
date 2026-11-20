# Záznam o činnostech zpracování (čl. 30 GDPR) — lukasdrsticka-ai-and-foto.com

Stav k **6. 10. 2026** · Správce: Lukáš Drštička, IČO 29790603, Uralská 689/7, Praha 6 · lukas.drsticka@gmail.com

| Činnost | Účel | Subjekty a údaje | Příjemci | Právní titul | Retence |
|---|---|---|---|---|---|
| Kontaktní formulář, poptávka přes agenta | Vyřízení poptávky | Jméno, e-mail, telefon (volitelně), služba, zpráva | Netlify Forms | čl. 6/1 b) — jednání před smlouvou | Max. 3 roky |
| Chat s agentem | Odpověď, navigace | Text dotazů | Netlify; Google Gemini (bez kontaktů), jen když FrameMind Solution odpověď nezná | čl. 6/1 f) — oprávněný zájem | Na serveru se neukládá; v prohlížeči jen v otevřené stránce (do obnovení stránky) |
| Paměť agenta | Navázání na minulou konverzaci | Souhrn témat bez kontaktů, náhodné ID | Upstash | čl. 6/1 a) — souhlas v chatu | Max. 180 dní; „Smazat profil" okamžitě |
| Hlas (aktualizováno 15. 11. 2026) | Hlasové ovládání | Vstup přes Web Speech API prohlížeče, text odpovědi pro Gemini TTS | Poskytovatel řečové služby prohlížeče; Google Gemini TTS | Aktivace uživatelem | Aplikace nahrávky nearchivuje; zpracování u poskytovatele ověřit samostatně |
| Bezpečnost a rate limit | Ochrana před zneužitím | IP, User-Agent, typ události | Netlify Blobs, Upstash, Gmail (upozornění správci) | čl. 6/1 f) | Události 30 dní; počítadlo po dobu okna limitu |
| Statistika agenta (ověřeno 20. 11. 2026) | Týdenní přehled používání | Denní součty podle typu události a povoleného kódu tématu bez obsahu chatu, navštívených stránek, kontaktů a identifikátorů návštěvníků | Vlastní PostgreSQL a schránka správce ve Stalwartu | Technický tok bez identifikátorů; síťové logy hostingu samostatně | Denní součty 90 dní; [provozní dokumentace](../AGENT-ANALYTICS.md) |

**DPIA:** není nutná — z kritérií WP29 je přítomno jen „nová technologie (AI)"; děti nejsou cílovou skupinou,
zpracování není rozsáhlé ani systematické. Revize při zapnutí dalších funkcí.

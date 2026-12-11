# emhadecko

Vzdělávací hra pro děti: jak naplánovat cestu veřejnou dopravou v okresech Kutná Hora a Kolín a pak si ji opravdu projet. Hra běží v prohlížeči nad skutečnými jízdními řády a polohami vlaků a autobusů.

**Stav:** vývojová verze ke společnému testování (viz [TESTOVANI.md](TESTOVANI.md)):
- **Mapa** okresu se skutečnými vlaky a autobusy, jízdní řád každé zastávky a celá trasa každého spoje.
- **Hrát** – 14 úkolů ve 4 úrovních (přímý spoj, přestup, čas příjezdu, zpoždění a výluka) a cesty mezi vlastními místy. Vyhodnocení podle skutečného jízdního řádu, hvězdy, body, odznaky a sbírka zastávek.
- **Venku** – živé vedení po skutečné cestě: na zastávku, čekání, příjezd vozidla, jízda, upozornění před výstupem, do cíle. Hlas, vibrace, displej stále zapnutý.
- **Já** – odznaky, vlastní místa (jen v zařízení), nastavení, slovníček pojmů, přenos postupu kódem.
- Instalace jako aplikace (PWA), mapa funguje i se slabým signálem.

## Hosting
- **Cloudflare Workers** (větev `cloudflare`, přechod probíhá): statický web ze složky `public/` (Workers Static Assets), serverové funkce `/api/*` – vstup `src/worker.ts`, obsluhy ve `functions/api/`, úložiště Workers KV (vazba `KV` ve `wrangler.toml`). Statické soubory jsou na bezplatném plánu bez omezení; Worker má limit 100 000 požadavků denně.
- Netlify (původní): `netlify/functions/`, `netlify.toml` – zůstává do dokončení přechodu.

## Struktura
- `public/` – webová aplikace (bez frameworku, ES moduly, vlastní písma)
  - `js/svet.js` – mapová data okresu (přehled + dlaždice ~2 × 2 km) a vykreslení ve stylu „kreslená mapa“
  - `js/provoz.js` – polohy vozidel z `/api/vozidla`; když živá data nejdou, jede označený ukázkový provoz
  - `data/okres/` – data okresu z OpenStreetMap (vytváří je GitHub Actions), `data/demo-kh/` – záložní výřez Kutné Hory
- `public/js/` – `app.js` (záložky), `mapa.js` (vykreslení a ovládání), `hra.js` (plánovací hra), `ukoly.js` (katalog úkolů), `venku.js` (hra venku), `ulozeni.js` (postup jen v zařízení), `pojmy.js` (slovníček)
- `netlify/functions/` – `GET /api/vozidla` (vozidla v okrese, cache 20 s), `GET /api/odjezdy?lat=&lon=[&cas=]` (jízdní řád zastávky, cache 60 s), `GET /api/spoj?trip=` (celá trasa spoje), `GET /api/plan?z=&do=&cas=[&prijezd=1]` (vyhledání spojení, cache 10 min, strop 500 dotazů denně)
- `lib/provoz.mts` – převod dat Transitous a odstranění duplicit
- `scripts/okres.mjs` – zpracování dat okresu: workflow *Mapová data okresu* stáhne balík OSM celé ČR od Geofabriku, nástrojem osmium z něj vyřízne okresy Kutná Hora (relace 441861) a Kolín (relace 441315) a skript z výřezu vytvoří dlaždice, místa a zastávky
- `test/` – testy: `npm test`

## Šetrnost k Transitous
Prohlížeč hráče nevolá Transitous přímo. Všechny dotazy jdou přes funkce na Netlify, jejichž odpovědi sdílí CDN: polohy vozidel se z Transitous načítají nejvýš zhruba třikrát za minutu bez ohledu na počet hráčů, odjezdy jedné zastávky nejvýš jednou za minutu. Dotazy nesou Referer a kontakt.

## Jak hra funguje
- **Plánování na mapě** – úkoly typu „ze školy k babičce do 15:30“: dítě vybírá zastávku, spoj a přestup, hra vyhodnotí cestu podle skutečného jízdního řádu a vysvětlí pojmy (odjezd, příjezd, přestup, směr jízdy, nástupiště, zpoždění, jízdní řád, zóny, jízdenka).
- **Hra venku** – naplánovaná cesta naživo: navedení na zastávku, čekání, upozornění na příjezd spoje, kontrola linky a směru, sledování jízdy a upozornění před výstupem.

## Soukromí
- Hra nesbírá osobní údaje dětí. Vlastní místa (domov, babička…) i poloha hráče zůstávají jen v zařízení.
- Na server se posílá jen ID zastávky nebo spoje, aby se zjistil jízdní řád.
- Žádná reklama, žádné nákupy, žádný chat.

## Data a služby
- Jízdní řády a polohy vozidel: [Transitous](https://transitous.org/) – [zdroje dat](https://transitous.org/sources/).
- Mapa: © přispěvatelé [OpenStreetMap](https://www.openstreetmap.org/copyright).

## Kontakt
Jan.novak.chvaletice@gmail.com

## Licence
MIT

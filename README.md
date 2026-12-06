# emhadecko

Vzdělávací hra pro děti: jak naplánovat cestu veřejnou dopravou v okrese Kutná Hora a pak si ji opravdu projet. Hra běží v prohlížeči nad skutečnými jízdními řády a polohami vlaků a autobusů.

**Stav:** etapa 1 – mapa okresu se skutečnými vlaky a autobusy a jízdním řádem zastávek.

## Struktura
- `public/` – webová aplikace (bez frameworku, ES moduly, vlastní písma)
  - `js/svet.js` – mapová data okresu (přehled + dlaždice ~2 × 2 km) a vykreslení ve stylu „kreslená mapa“
  - `js/provoz.js` – polohy vozidel z `/api/vozidla`; když živá data nejdou, jede označený ukázkový provoz
  - `data/okres/` – data okresu z OpenStreetMap (vytváří je GitHub Actions), `data/demo-kh/` – záložní výřez Kutné Hory
- `netlify/functions/` – `GET /api/vozidla` (vozidla v okrese, sdílená cache 20 s) a `GET /api/odjezdy?lat=&lon=` (jízdní řád zastávky, cache 60 s)
- `lib/provoz.mts` – převod dat Transitous a odstranění duplicit
- `scripts/okres.mjs` – zpracování dat okresu: workflow *Mapová data okresu* stáhne balík OSM celé ČR od Geofabriku, nástrojem osmium z něj vyřízne okres (relace 441861) a skript z výřezu vytvoří dlaždice, místa a zastávky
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

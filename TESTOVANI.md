# Testování emhadecka

Automatické testy (`npm test`) ověřují zpracování dat, převod jízdních řádů a katalog úkolů. Celou aplikaci jsem prošel v prohlížeči bez grafického rozhraní se simulovanými odpověďmi serveru a se simulovanou polohou. Následující body ale ověří jen skutečné zařízení a skutečná data. Postupujte prosím podle nich.

## 1. Mapa a jízdní řád (záložka Mapa)
- [ ] Mapa celého okresu se načte. Po přiblížení se ukážou budovy, zastávky a místa.
- [ ] Vlaky a autobusy se pohybují plynule, nemizí a neblikají. V hlavičce je „živě · N vozidel“.
- [ ] Po klepnutí na vozidlo se ukáže linka, úsek, příjezd, zpoždění a celá trasa spoje na mapě i v seznamu zastávek.
- [ ] Po klepnutí na zastávku se ukážou odjezdy. Po klepnutí na řádek odjezdu se ukáže trasa spoje.
- [ ] Filtry Vlaky / Autobusy / MHD / Místa skrývají a zobrazují vrstvy.
- [ ] Na telefonu je mapa plynulá při posunu i přibližování dvěma prsty.

## 2. Plánovací hra (záložka Hrát)
- [ ] Úroveň 1, úkol „Do divadla v Čáslavi“: vyberte zastávku, spoj a výstup a dojděte pěšky. Výsledek má hvězdy, body a vzorové spojení.
- [ ] Záměrně zvolte spoj opačným směrem. Hra má upozornit na směr jízdy.
- [ ] Úroveň 2: dojeďte s přestupem.
- [ ] Úroveň 3 (čas příjezdu): zkuste přijet pozdě. Hra má úkol nepočítat.
- [ ] Úroveň 4: při výluce nejde vybrat zakázaný druh dopravy.
- [ ] Úroveň 2 se odemkne po splnění dvou úkolů z úrovně 1.

## 3. Moje místa (záložka Já)
- [ ] Přidejte si dvě místa, například Domov a Babičku: + Přidat místo, klepnout do mapy, zadat název, uložit.
- [ ] V záložce Hrát se objeví „Moje cesty“ mezi těmito místy a dají se zahrát.
- [ ] Kód pro přenos jde zobrazit a vložit v jiném prohlížeči.

## 4. Hra venku (záložka Venku), poprvé s dítětem a doprovodem
- [ ] Prohlížeč se zeptá na polohu. Po povolení se najde nejbližší zastávka a nabídnou se spojení.
- [ ] Na zastávku vede šipka se vzdáleností. Po příchodu se hra přepne na „Počkej tady“ s odpočtem.
- [ ] Zhruba 90 s před odjezdem, nebo když je vozidlo blízko, se ukáže „Přijíždí“: animace, vibrace a hlas.
- [ ] Po stisknutí „Nastoupil(a) jsem“ ukazuje hra zbývající zastávky.
- [ ] Jednu zastávku před výstupem přijde upozornění „Příští zastávka je tvoje“ (vibrace a hlas).
- [ ] Po výstupu hra navede do cíle a připíše odznak „Cestovatel naostro“.
- [ ] Displej se během cesty sám nevypíná.

Známá omezení:
- Když je telefon zamčený nebo prohlížeč na pozadí, webová aplikace polohu nesleduje. Na iPhonu to platí vždy. Displej proto během cesty zůstává zapnutý.
- MHD se rozpoznává podle označení „MHD n“ v datech PID.
- Dálkové spoje bez mezilehlých zastávek (FlixBus, railjet) se na mapě nezobrazují.

## 5. Instalace a slabý signál
- [ ] V Chromu na Androidu nebo přes „Přidat na plochu“ v Safari jde aplikace nainstalovat.
- [ ] Po prvním načtení se mapa otevře i bez signálu. Živá data a jízdní řád pak hlásí, že nejdou načíst.

## Hlášení chyb
U každé chyby prosím uveďte zařízení, čas, záložku a co jste dělali. Pomůže i snímek obrazovky.

// Jízdenky: co má dítě vědět, než nastoupí. Bez cen – ty se mění; jen zásady podle Tarifu PID
// a podmínek Českých drah (ověřeno 12/2026 na pid.cz a cd.cz). Rodičům odkaz na úplné informace.
import { esc } from './cesta.js';

export const ODKAZ_PID = 'https://pid.cz/jizdne-a-tarif/';

// krátká připomínka podle druhu spoje (hra venku: čekání na zastávce, výsledek úkolu)
export function jizdenkaTip(druh) {
  if (druh === 'vlak') return `<div class="jizdenka"><b>🎫 Jízdenka do vlaku</b>
    <p>Kup si ji <b>před nástupem</b> – v aplikaci (s rodičem), na pokladně nebo v automatu na nádraží.
    Papírovou jízdenku z automatu nezapomeň <b>označit</b> v označovači. Když si nevíš rady, hned po nástupu se zeptej průvodčího.</p></div>`;
  if (druh === 'mhd') return `<div class="jizdenka"><b>🎫 Jízdenka do městského autobusu</b>
    <p>Měj ji připravenou předem, nebo se při nástupu zeptej řidiče, jakou jízdenku potřebuješ.
    V každém městě to může být trochu jinak.</p></div>`;
  return `<div class="jizdenka"><b>🎫 Jízdenka do autobusu</b>
    <p>Nastup <b>předními dveřmi</b> a ukaž řidiči jízdenku. Když ji nemáš, kup si ji přímo u řidiče –
    řekni mu, <b>kam jedeš</b> a kolik ti je. Jízdenka od řidiče platí hned, nic neoznačuješ.</p></div>`;
}

// co zkontrolovat při příjezdu spoje
export const jizdenkaKontrola = druh => druh === 'vlak'
  ? 'jízdenku – koupenou a označenou'
  : 'jízdenku – ukaž ji řidiči, nebo si ji u něj kup';

// celý průvodce (záložka Já)
export function pruvodceJizdenkou() {
  const P = [
    ['Proč jízdenka?', 'Jízdenka je doklad, že máš jízdu zaplacenou. Bez ní se nejezdí – a když přijde revizor (přepravní kontrolor), hrozí pokuta. Jízdenku měj u sebe celou cestu.'],
    ['Kolik platí děti?', 'Děti do 6 let jezdí v PID zdarma, ale jen s doprovodem staršího než 10 let. Děti od 6 do 15 let platí mimo Prahu zvýhodněné (poloviční) jízdné. Ve vlacích Českých drah jezdí děti do 6 let ve 2. třídě zdarma (potřebují bezplatnou jízdenku) a děti od 6 do 18 let mají slevu 50 %. Někdy je potřeba doložit věk – zeptej se rodičů.'],
    ['Autobus', 'Nastupuj předními dveřmi a ukaž řidiči jízdenku. Nemáš-li ji, kup si ji u řidiče bez přirážky: řekni, kam jedeš. Zaplatit jde i kartou. Jízdenka od řidiče platí hned.'],
    ['Vlak', 'Jízdenku si kup před nástupem: v aplikaci PID Lítačka (s rodičem), na pokladně nebo v automatu. Papírovou jízdenku koupenou předem je potřeba označit. Nevíš-li si rady, zeptej se průvodčího.'],
    ['Přestup', 'S jednou jízdenkou PID můžeš přestupovat, dokud platí – hlídej čas i pásma, pro které je koupená.'],
    ['Městská doprava', 'V městských autobusech (MHD) mohou platit jiné jízdenky a ceny. Zeptej se řidiče nebo se podívej na zastávku.'],
  ];
  return `<div class="jizdenka-pruvodce">${P.map(([h, t]) => `<details><summary>${esc(h)}</summary><p>${esc(t)}</p></details>`).join('')}
    <p class="pozn">Pro rodiče: ceny a úplné podmínky najdete na <a href="${ODKAZ_PID}" target="_blank" rel="noopener">pid.cz/jizdne-a-tarif</a> a u Českých drah. Hra jízdenky neprodává.</p></div>`;
}

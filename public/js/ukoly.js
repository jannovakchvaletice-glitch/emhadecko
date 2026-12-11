// Katalog úkolů. Místa se hledají podle typu a názvu v datech okresu (OpenStreetMap), takže jsou skutečná.
// cas: { hhmm, pracovni, typ: 'odjezd' (vyraz nejdřív v) | 'prijezd' (buď tam nejpozději v) | 'ted' (jeď hned) }
// zakaz: druh dopravy, který kvůli výluce nejede ('vlak' | 'bus')
export const UROVNE = [
  { id: 1, nazev: 'Přímý spoj', popis: 'Najdi jeden spoj, který tě doveze z místa A do místa B.', pojmy: ['jizdni_rad', 'odjezd', 'linka', 'smer'] },
  { id: 2, nazev: 'Přestup', popis: 'Někdy jeden spoj nestačí – vystoupíš a pojedeš dál jiným.', pojmy: ['prestup', 'nastupiste'] },
  { id: 3, nazev: 'Přijeď včas', popis: 'Musíš někde být v určitou hodinu. Hledej podle času příjezdu.', pojmy: ['prijezd'] },
  { id: 4, nazev: 'Zpoždění a výluka', popis: 'Ne vždy jede všechno podle plánu. Poraď si!', pojmy: ['zpozdeni', 'vyluka'] },
];

export const UKOLY = [
  { id: 'u1', uroven: 1, nazev: 'Z hlavního nádraží do muzea stříbra', a: ['nadrazi', 'Kutná Hora hlavní nádraží'], b: ['muzeum', 'České muzeum stříbra'], cas: { hhmm: '10:00', typ: 'odjezd' },
    text: 'Přijel jsi vlakem na hlavní nádraží v Kutné Hoře a chceš se podívat do muzea stříbra v centru.' },
  { id: 'u2', uroven: 1, nazev: 'Do divadla v Čáslavi', a: ['nadrazi', 'Kutná Hora město'], b: ['divadlo', 'Dusíkovo divadlo Čáslav'], cas: { hhmm: '15:00', typ: 'odjezd' },
    text: 'Z nádraží Kutná Hora město se chceš dostat do Dusíkova divadla v Čáslavi.' },
  { id: 'u3', uroven: 1, nazev: 'Z Čáslavi do kostnice', a: ['nadrazi', 'Čáslav'], b: ['muzeum', 'Kostnice v Sedlci (Ossuary)'], cas: { hhmm: '09:30', typ: 'odjezd' },
    text: 'Jsi na nádraží v Čáslavi a chceš vidět slavnou kostnici v Sedlci.' },
  { id: 'u4', uroven: 1, nazev: 'Na plovárnu', a: ['muzeum', 'Kostnice v Sedlci (Ossuary)'], b: ['koupaliste', 'Kutnohorská plovárna'], cas: { hhmm: '13:00', typ: 'odjezd' },
    text: 'Po prohlídce kostnice v Sedlci se chceš jít vykoupat na plovárnu.' },
  { id: 'u5', uroven: 2, nazev: 'Ze Zruče do Čáslavi', a: ['skola', 'I. Základní škola Zruč nad Sázavou'], b: ['divadlo', 'Dusíkovo divadlo Čáslav'], cas: { hhmm: '13:30', typ: 'odjezd' },
    text: 'Po škole ve Zruči nad Sázavou jedeš na představení do Čáslavi. Asi budeš přestupovat.' },
  { id: 'u6', uroven: 2, nazev: 'Z Uhlířských Janovic do nemocnice', a: ['skola', 'ZŠ Uhlířské Janovice'], b: ['nemocnice', 'Nemocnice Kutná Hora'], cas: { hhmm: '14:00', typ: 'odjezd' },
    text: 'Jedeš navštívit babičku do nemocnice v Kutné Hoře.' },
  { id: 'u7', uroven: 2, nazev: 'Ze zámku Žleby do muzea', a: ['pamatka', 'Zámek Žleby'], b: ['muzeum', 'České muzeum stříbra'], cas: { hhmm: '11:00', typ: 'odjezd' },
    text: 'Po výletě na zámek Žleby chceš stihnout ještě muzeum stříbra v Kutné Hoře.' },
  { id: 'u8', uroven: 3, nazev: 'Do školy v Čáslavi na 7:50', a: ['nadrazi', 'Kutná Hora město'], b: ['skola', 'ZŠ Čáslav, Masarykova'], cas: { hhmm: '07:50', typ: 'prijezd', pracovni: true },
    text: 'Bydlíš kousek od nádraží Kutná Hora město a do školy v Čáslavi musíš dorazit nejpozději v 7:50.' },
  { id: 'u9', uroven: 3, nazev: 'Na gymnázium v Kutné Hoře', a: ['nadrazi', 'Čáslav'], b: ['skola', 'Gymnázium Jiřího Ortena'], cas: { hhmm: '07:55', typ: 'prijezd', pracovni: true },
    text: 'Z Čáslavi jezdíš na gymnázium v Kutné Hoře. Vyučování začíná v 8:00 – buď tam do 7:55.' },
  { id: 'u10', uroven: 3, nazev: 'Z Kácova do učení', a: ['nadrazi', 'Kácov'], b: ['skola', 'SOŠ a SOU řemesel Kutná Hora'], cas: { hhmm: '07:45', typ: 'prijezd', pracovni: true },
    text: 'Z Kácova jezdíš do učiliště v Kutné Hoře, kde musíš být v 7:45.' },
  { id: 'u11', uroven: 3, nazev: 'Do kina na 17:00', a: ['nadrazi', 'Kutná Hora hlavní nádraží'], b: ['kino', 'Kino Miloše Formana'], cas: { hhmm: '17:00', typ: 'prijezd' },
    text: 'Film v čáslavském kině začíná v 17:00. Nesmíš přijít pozdě!' },
  { id: 'u12', uroven: 4, nazev: 'Výluka: vlaky nejedou', a: ['nadrazi', 'Kutná Hora hlavní nádraží'], b: ['nemocnice', 'Městská nemocnice Čáslav'], cas: { hhmm: '10:00', typ: 'odjezd' }, zakaz: 'vlak',
    text: 'Na trati se opravuje a vlaky dnes nejezdí. Dostaň se do čáslavské nemocnice jinak.' },
  { id: 'u13', uroven: 4, nazev: 'Výluka: autobusy nejedou', a: ['nadrazi', 'Kutná Hora město'], b: ['divadlo', 'Dusíkovo divadlo Čáslav'], cas: { hhmm: '16:00', typ: 'odjezd' }, zakaz: 'bus',
    text: 'Silnice do Čáslavi je zavřená a autobusy jezdí oklikou. Zkus to vlakem.' },
  { id: 'u14', uroven: 4, nazev: 'Jeď hned a hlídej zpoždění', a: ['nadrazi', 'Kutná Hora město'], b: ['kino', 'Kino Miloše Formana'], cas: { typ: 'ted' },
    text: 'Tenhle úkol se hraje teď, se skutečnými zpožděními. Podívej se na tabuli, jestli tvůj spoj nemá zpoždění.' },
  // okres Kolín
  { id: 'u15', uroven: 1, nazev: 'Z kolínského nádraží do Vodního světa', a: ['nadrazi', 'Kolín'], b: ['koupaliste', 'Vodní svět Kolín'], cas: { hhmm: '13:00', typ: 'odjezd' },
    text: 'Přijel jsi vlakem do Kolína a chceš se jít vykoupat do Vodního světa. Zkus městskou dopravu.' },
  { id: 'u16', uroven: 2, nazev: 'Z Peček do skanzenu v Kouřimi', a: ['nadrazi', 'Pečky'], b: ['muzeum', 'Skansen Kouřim'], cas: { hhmm: '09:30', typ: 'odjezd' },
    text: 'Z nádraží v Pečkách jedeš na výlet do skanzenu v Kouřimi. Asi budeš přestupovat.' },
  { id: 'u17', uroven: 2, nazev: 'Z Kutné Hory do kolínské nemocnice', a: ['nadrazi', 'Kutná Hora hlavní nádraží'], b: ['nemocnice', 'Oblastní nemocnice Kolín'], cas: { hhmm: '14:00', typ: 'odjezd' },
    text: 'Jedeš z Kutné Hory navštívit dědu do nemocnice v Kolíně.' },
  { id: 'u18', uroven: 3, nazev: 'Ze Zásmuk na průmyslovku', a: ['nadrazi', 'Zásmuky'], b: ['skola', 'SPŠ Kolín'], cas: { hhmm: '07:45', typ: 'prijezd', pracovni: true },
    text: 'Bydlíš v Zásmukách a na průmyslovku v Kolíně musíš dorazit nejpozději v 7:45.' },
  { id: 'u19', uroven: 3, nazev: 'Z Týnce do kina na 17:30', a: ['nadrazi', 'Týnec nad Labem'], b: ['kino', 'Kino 99'], cas: { hhmm: '17:30', typ: 'prijezd' },
    text: 'Film v kolínském Kině 99 začíná v 17:30. Z Týnce nad Labem tam musíš být včas.' },
  { id: 'u20', uroven: 4, nazev: 'Výluka mezi Kolínem a Kutnou Horou', a: ['nadrazi', 'Kolín'], b: ['muzeum', 'České muzeum stříbra'], cas: { hhmm: '10:00', typ: 'odjezd' }, zakaz: 'vlak',
    text: 'Na trati z Kolína do Kutné Hory se opravuje a vlaky nejezdí. Dostaň se do muzea stříbra jinak.' },
];

const norm = s => String(s || '').replace(/[‎‏]/g, '').trim().toLowerCase();
// najde místo v datech: místa (POI) a pro nádraží i železniční zastávky
export function najdiMisto(svet, [typ, nazev]) {
  const n = norm(nazev);
  const p = svet.poi.find(x => x.t === typ && norm(x.n) === n) || svet.poi.find(x => norm(x.n) === n);
  if (p) return { x: p.x, y: p.y, n: p.n.replace(/[‎‏]/g, '').trim(), t: p.t };
  if (typ === 'nadrazi') { const z = svet.stops.find(s => norm(s.n) === n); if (z) return { x: z.x, y: z.y, n: z.n, t: 'nadrazi' }; }
  return null;
}

// úkoly z vlastních míst hráče (domov, babička…): z každého místa do každého jiného
export function ukolyZMist(mista) {
  const out = [];
  for (const a of mista) for (const b of mista) if (a.id !== b.id)
    out.push({ id: `m-${a.id}-${b.id}`, uroven: 2, vlastni: true, nazev: `Z místa ${a.nazev} do místa ${b.nazev}`, am: a, bm: b, cas: { hhmm: '14:00', typ: 'odjezd' },
      text: `Naplánuj si cestu z místa „${a.nazev}“ do místa „${b.nazev}“. Tuhle cestu si pak můžeš zkusit i naostro venku.` });
  return out;
}

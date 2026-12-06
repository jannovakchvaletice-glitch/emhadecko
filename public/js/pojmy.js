// Slovníček pojmů, které se dítě ve hře učí.
export const POJMY = {
  jizdni_rad: ['Jízdní řád', 'Seznam, kdy který spoj odjíždí ze zastávky a kdy kam přijede. Najdeš ho na zastávce, na nádraží nebo v telefonu.'],
  odjezd: ['Odjezd', 'Čas, kdy spoj ze zastávky vyjede. Na zastávce je dobré být aspoň pár minut předem – autobus na tebe nepočká.'],
  prijezd: ['Příjezd', 'Čas, kdy spoj dorazí do zastávky. Když potřebuješ někde být v určitou hodinu, hledáš spoj podle příjezdu.'],
  linka: ['Linka', 'Číslo nebo označení trasy, po které spoj jezdí, třeba autobus 705 nebo vlak S28. Najdeš ho vpředu na autobusu.'],
  spoj: ['Spoj', 'Jedna konkrétní jízda linky v určitý čas – třeba autobus 705, který odjíždí v 7:42.'],
  smer: ['Směr jízdy', 'Cílová zastávka, kam spoj jede. Je napsaná vpředu na autobusu nebo vlaku. Stejná linka jezdí oběma směry – pohlídej si, který potřebuješ.'],
  prestup: ['Přestup', 'Když vystoupíš z jednoho spoje a nastoupíš do jiného. Potřebuješ na to chvilku času, a někdy musíš přejít na jiné nástupiště.'],
  nastupiste: ['Nástupiště', 'Místo na zastávce nebo nádraží, odkud spoj odjíždí. Na velkých nádražích jich je víc a mají čísla.'],
  zpozdeni: ['Zpoždění', 'Spoj jede později, než je napsáno v jízdním řádu, třeba kvůli zácpě nebo počasí. V aplikaci uvidíš, o kolik minut.'],
  vyluka: ['Výluka', 'Když se na trati opravuje a spoje tam dočasně nejezdí. Místo nich často jezdí náhradní autobus nebo musíš jet jinudy.'],
  zastavka_na_znameni: ['Zastávka na znamení', 'Spoj zastaví jen tehdy, když někdo chce vystoupit nebo nastoupit. Ve vozidle zmáčkni tlačítko STOP, na zastávce dej řidiči znamení rukou.'],
  zona: ['Pásmo (zóna)', 'Území je rozdělené na pásma. Cena jízdenky závisí na tom, přes kolik pásem pojedeš.'],
  jizdenka: ['Jízdenka', 'Doklad, že máš jízdu zaplacenou. Kupuje se před jízdou nebo u řidiče a během jízdy ji musíš mít u sebe. Děti mají často slevu.'],
};
export const pojem = (k, intro = 'Víš, co je') => {
  const p = POJMY[k]; if (!p) return '';
  return `<p class="tip"><b>${intro} ${p[0].toLowerCase()}?</b> ${p[1]}</p>`;
};

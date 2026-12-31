// Pojistka při nasazení nové verze: server chvíli vydává zčásti staré a zčásti nové soubory. Když k sobě nepatří,
// aplikace se vůbec nespustí; tento samostatný skript ji pak sám načte znovu. Běžící hru (emhBezi) nikdy nepřeruší.
(function () {
  var KLIC = 'emh-pojistka', PRODLEVY = [3000, 6000, 15000, 30000], resi = false;
  function pokusy() {   // −1 = úložiště nejde použít, pokusy nelze počítat → samo nenačítat (hrozilo by načítání dokola)
    try { var z = JSON.parse(sessionStorage.getItem(KLIC) || 'null'), n = z && Date.now() - z.t < 5 * 60000 ? z.n : 0; sessionStorage.setItem(KLIC, JSON.stringify({ n: n + 1, t: Date.now() })); return n; } catch (e) { return -1; }
  }
  function ukaz(text, tlacitko) {
    var d = document.createElement('div'), p = document.createElement('p');
    d.setAttribute('role', 'alert');
    d.style.cssText = 'position:fixed;left:50%;top:40%;transform:translate(-50%,-50%);width:min(88vw,360px);box-sizing:border-box;z-index:99;background:#fffbf0;color:#4a3628;border:3px solid #6b4f3a;border-radius:18px;padding:16px;text-align:center;font:700 16px/1.4 Nunito,system-ui,sans-serif';
    p.style.cssText = 'margin:0'; p.textContent = text; d.append(p);
    if (tlacitko) {
      var b = document.createElement('button'); b.textContent = 'Načíst znovu'; b.onclick = function () { location.reload(); };
      b.style.cssText = 'margin-top:12px;min-height:48px;width:100%;border:2px solid #6b4f3a;border-radius:12px;background:#b4461f;color:#fff;font:800 16px Nunito,system-ui,sans-serif'; d.append(b);
    }
    document.body.append(d);
  }
  window.addEventListener('error', function (e) {
    if (window.emhBezi || resi) return;
    var c = e.target, modul = c && c !== window && c.tagName === 'SCRIPT' && c.type === 'module';
    if (!modul && (c !== window || !e.filename || e.filename.indexOf(location.origin + '/') !== 0)) return;   // cizí skript, obrázek apod.
    resi = true;
    if (!navigator.onLine) {
      ukaz('Bez připojení se teď nepodařilo načíst všechno. Po připojení se stránka načte sama.', true);
      window.addEventListener('online', function () { location.reload(); }); return;
    }
    var n = pokusy();
    if (n < 0 || n >= PRODLEVY.length) { ukaz('Načtení se nepodařilo. Pomůže připojení k internetu a nový pokus.', true); return; }
    ukaz('Připravuje se nová verze. Stránka se za chvíli sama načte znovu.');
    setTimeout(function () { location.reload(); }, PRODLEVY[n]);
  }, true);
  window.addEventListener('load', function () { if (window.emhBezi) try { sessionStorage.removeItem(KLIC); } catch (e) { /* bez úložiště */ } });
})();

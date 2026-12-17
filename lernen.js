// Interaktive Einführung für die Dienstplan-App: führt Schritt für Schritt durch die App,
// hebt die echten Bedienelemente hervor und wartet bei manchen Schritten auf ein Antippen.
// Es werden keine Daten geändert (nur Tabs wechseln, Standort/Tag auswählen).
(function () {
  var $ = function (s) { return document.querySelector(s); };
  var tab = function (n) { var b = document.querySelector('.tab-btn[data-tab="' + n + '"]'); if (b) b.click(); };
  var istAdmin = function () { var b = $("#tabAdmin"); return !!b && !b.classList.contains("hidden"); };
  var tagZelle = function () { return $(".dp-kal-fahrtag:not(.dp-kal-vorbei)") || $(".dp-kal-fahrtag"); };
  var panelVon = function (s) { var e = $(s); return e ? (e.closest(".panel") || e) : null; };

  var LEKTIONEN = {
    start: {
      titel: "Einführung",
      schritte: [
        { vor: function () { tab("dienstplan"); }, text: function () { return "Willkommen im <strong>Dienstplan</strong> des Kuckucks-Bähnel! 🚂<br>In ca. 2 Minuten zeige ich dir, wie du dich für Kassendienste einträgst. Dabei wird <strong>nichts geändert</strong>. Mit ✕ kannst du jederzeit abbrechen."; } },
        { ziel: function () { var e = $("#dpName"); return e && e.parentElement; }, text: function () { return "<strong>Dein Name</strong> steht so im Dienstplan, wenn du eingeplant wirst. Trage ihn ein und tippe auf „Speichern“ (falls er noch nicht stimmt)."; } },
        { ziel: function () { return $("#dpStandortGroup"); }, warte: { sel: "#dpStandortGroup .toggle-btn" }, text: function () { return "Jeder <strong>Standort</strong> (Neustadt, Lambrecht, Elmstein) hat seinen eigenen Plan. <strong>Tippe jetzt einen Standort an.</strong>"; } },
        { ziel: function () { return $("#dpKalender"); }, text: function () { return "Der <strong>Kalender</strong> zeigt alle Fahrtage. Farbige Tage haben eine Fahrt:<br>🟩 R = Regelfahrtag · 🟪 W = Weinzugfahrt · 🟥 N = Nikolaus · 🟧 S = Sonderfahrt (mit Freitext).<br>Die Zahl <strong>0/2</strong> heißt: 0 Personen eingeplant, 2 werden gebraucht. Rot = es fehlt noch jemand."; } },
        { ziel: tagZelle, warte: { sel: "[data-dp-tag]" }, text: function () { return "<strong>Tippe einen farbigen Fahrtag an</strong>, um Details zu sehen."; } },
        { ziel: function () { var b = $('[data-dp="verf"]'); return b && b.parentElement; }, text: function () { return "Hier sagst du, ob du an dem Tag Zeit hast:<br>✅ <strong>Kann</strong> – du wirst direkt eingeplant<br>🤔 <strong>Vielleicht</strong> – ein Admin sieht es und fragt nach<br>❌ <strong>Kann nicht</strong> – nur zur Info<br>Mit „zurücknehmen“ machst du es rückgängig. (Probiere es nach der Einführung aus.)"; } },
        { ziel: function () { return panelVon("#dpMeine"); }, text: function () { return "Unter <strong>Meine Dienste</strong> siehst du alle Tage, an denen du eingeplant bist, mit Standort und Zeit. Das ★ im Kalender zeigt dir das auch."; } },
        { ziel: function () { return panelVon("#dpVertretung"); }, text: function () { return "Kannst du doch nicht? Tippe bei deinem Dienst auf <strong>„Vertretung suchen“</strong>. Alle anderen bekommen dann eine Push-Nachricht. Hier siehst du, wer gerade Ersatz sucht, und kannst mit <strong>„Übernehmen“</strong> einspringen."; } },
        { vor: function () { tab("mitteilungen"); }, ziel: function () { return $("#pushToggleBtn"); }, text: function () { return "Im Reiter <strong>Mehr</strong> schaltest du die <strong>Benachrichtigungen</strong> ein. Du bekommst dann:<br>• 7 und 2 Tage vorher eine Meldung, wenn Dienste unbesetzt sind<br>• am Vortag eine Erinnerung an deinen Dienst<br>• eine Nachricht, wenn jemand Vertretung sucht<br>Am iPhone muss die App dafür zum Home-Bildschirm hinzugefügt sein."; } },
        { ziel: function () { return $("#kalenderBox"); }, text: function () { return "Mit <strong>„Meine Dienste exportieren“</strong> kommen deine Dienste in den Handy-Kalender."; } },
        { ziel: function () { return $("#weitereAppsBox"); }, text: function () { return "Hier findest du die <strong>Kassenapp</strong> und den <strong>Fahrgastzähler</strong>. Weiter unten kannst du den Dienstplan wie eine App installieren."; } },
        { vor: function () { tab("dienstplan"); }, text: function () { return "🎉 <strong>Geschafft!</strong> Du kennst jetzt die wichtigsten Funktionen. Die Einführung findest du jederzeit im Reiter „Mehr“ wieder."; } }
      ]
    },
    admin: {
      titel: "Admin-Einführung",
      schritte: [
        { vor: function () { tab("admin"); }, text: function () { return "Als <strong>Admin</strong> kannst du mehr: Nutzer freischalten, Pushes senden, Fahrten und Dienste planen. Es wird nichts geändert, solange du nur „Weiter“ tippst."; } },
        { ziel: function () { return panelVon("#freigabenListe"); }, text: function () { return "<strong>Freigaben:</strong> Neue Nutzer registrieren sich selbst und erscheinen hier. Erst nach „Freischalten“ dürfen sie den Dienstplan nutzen. Der rote Punkt am Reiter zeigt, dass jemand wartet."; } },
        { ziel: function () { return panelVon("#pushTitel"); }, text: function () { return "<strong>Push-Nachricht senden:</strong> Titel und Text eingeben, dann „Senden“. Die Nachricht geht nach ca. 1 Minute an alle freigegebenen Nutzer. „Offene Dienste melden“ erstellt automatisch eine Liste der nächsten 14 Tage."; } },
        { vor: function () { tab("dienstplan"); }, ziel: tagZelle, warte: { sel: "[data-dp-tag]" }, text: function () { return "<strong>Tippe einen Tag im Kalender an.</strong> Für Admins erscheinen dann Zusatzfunktionen."; } },
        { ziel: function () { return $("#tab-dienstplan .dp-admin"); }, text: function () { return "<strong>Fahrt anlegen:</strong> Art wählen (bei „Sonderfahrt / Freitext“ kannst du einen Text eingeben, der im Kalender steht), Zug wählen, „+ Fahrt anlegen“. Mit „Fahrt löschen“ nimmst du sie wieder raus."; } },
        { ziel: function () { var b = $('[data-dp="einplanen"]'); return b && b.parentElement; }, text: function () { return "<strong>Einplanen:</strong> Person, optional Zeit von/bis, dann „Einplanen“. Mit − und + stellst du ein, <strong>wie viele Leute</strong> an dem Tag gebraucht werden (Standard 2)."; } },
        { ziel: function () { return $("#fpBox"); }, text: function () { return "<strong>Push für diesen Fahrtag:</strong> „Offene Dienste melden“ schickt allen, wie viele Leute an diesem Tag noch fehlen. Oder schreibe eine eigene Nachricht. Hat der Tag keine Fahrt mehr, kannst du ihn hier komplett entfernen."; } },
        { vor: function () { tab("admin"); }, ziel: function () { return $("#fpLeer"); }, text: function () { return "<strong>Kalender aufräumen</strong> entfernt alte Tage ohne Fahrt, Einplanung und Meldung, z. B. das rote 0/2 nach dem Löschen einer Fahrt."; } },
        { vor: function () { tab("dienstplan"); }, text: function () { return "🎉 <strong>Fertig!</strong> Automatisch läuft außerdem: Erinnerung 7 und 2 Tage vorher bei unbesetzten Diensten, persönliche Erinnerung am Vortag und die Meldung bei Vertretungssuche."; } }
      ]
    }
  };

  var css = [
    ".tut-start{margin-bottom:14px;border:2px dashed #e6b32a}",
    ".tut-btns{display:flex;flex-wrap:wrap;gap:8px}",
    ".tut-box{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);width:min(560px,calc(100vw - 24px));z-index:2000;background:#fffbe8;border:3px solid #e6b32a;border-radius:14px;padding:12px 14px 10px;box-shadow:0 8px 24px rgba(0,0,0,.35);color:#201c15}",
    ".tut-kopf{display:flex;justify-content:space-between;align-items:center;font-weight:800;font-size:.82rem;color:#6b4e00;margin-bottom:6px}",
    ".tut-x{background:none;border:none;font-size:1.1rem;cursor:pointer;color:#6b4e00}",
    ".tut-text{font-size:.95rem;line-height:1.5;max-height:38vh;overflow-y:auto}",
    ".tut-bar{height:6px;border-radius:3px;background:#efe2ac;margin:10px 0 8px;overflow:hidden}",
    ".tut-bar span{display:block;height:100%;background:#e6b32a;transition:width .3s}",
    ".tut-fuss{display:flex;justify-content:flex-end;gap:8px}",
    ".tut-ziel{outline:4px solid #f5a300!important;outline-offset:3px;border-radius:8px;animation:tutpuls 1.2s ease-in-out infinite;position:relative;z-index:150}",
    "@keyframes tutpuls{50%{box-shadow:0 0 0 10px rgba(245,163,0,.35)}}",
    "body.tut-aktiv{padding-bottom:300px}"
  ].join("\n");
  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  var box = document.createElement("div");
  box.id = "lernBox"; box.className = "tut-box"; box.style.display = "none";
  var tut = null;

  function toast(t) { var x = $("#toast"); if (!x) return; x.textContent = t; x.classList.add("show"); setTimeout(function () { x.classList.remove("show"); }, 3500); }

  function ziel(schritt, versuch) {
    document.querySelectorAll(".tut-ziel").forEach(function (n) { n.classList.remove("tut-ziel"); });
    var z = null;
    try { z = schritt.ziel ? schritt.ziel() : null; } catch (e) { z = null; }
    if (z) { z.classList.add("tut-ziel"); z.scrollIntoView({ behavior: "smooth", block: "center" }); }
    else if (schritt.ziel && versuch < 6) setTimeout(function () { if (tut && tut.schritte[tut.i] === schritt) ziel(schritt, versuch + 1); }, 250);
  }

  function zeige() {
    var l = LEKTIONEN[tut.id], s = l.schritte[tut.i];
    if (s.vor) { try { s.vor(); } catch (e) { /* ignorieren */ } }
    var letzter = tut.i === l.schritte.length - 1;
    var proz = Math.round(((tut.i + 1) / l.schritte.length) * 100);
    box.innerHTML = '<div class="tut-kopf"><span>🎓 ' + l.titel + ' · Schritt ' + (tut.i + 1) + ' von ' + l.schritte.length + '</span>' +
      '<button type="button" class="tut-x" data-lern="ende" aria-label="Beenden">✕</button></div>' +
      '<div class="tut-text">' + s.text() + '</div><div class="tut-bar"><span style="width:' + proz + '%"></span></div>' +
      '<div class="tut-fuss">' +
      (tut.i > 0 ? '<button type="button" class="btn btn-ghost btn-small" data-lern="zurueck">Zurück</button>' : "") +
      (s.warte ? '<button type="button" class="btn btn-ghost btn-small" data-lern="weiter">Überspringen</button>'
               : '<button type="button" class="btn btn-brass btn-small" data-lern="weiter">' + (letzter ? "Fertig" : "Weiter") + "</button>") + "</div>";
    box.style.display = "";
    document.body.classList.add("tut-aktiv");
    setTimeout(function () { ziel(s, 0); }, 150);
  }
  function starten(id) {
    if (!document.body.contains(box)) document.body.appendChild(box);
    tut = { id: id, i: 0, schritte: LEKTIONEN[id].schritte };
    try { localStorage.setItem("kb_dp_lernen", "1"); } catch (e) { /* ignorieren */ }
    var h = $("#lernHinweis"); if (h) h.remove();
    zeige();
  }
  function beenden(fertig) {
    tut = null; box.style.display = "none";
    document.body.classList.remove("tut-aktiv");
    document.querySelectorAll(".tut-ziel").forEach(function (n) { n.classList.remove("tut-ziel"); });
    if (fertig) toast("Einführung abgeschlossen 🎉");
  }
  function weiter() { if (!tut) return; if (tut.i >= tut.schritte.length - 1) { beenden(true); return; } tut.i++; zeige(); }

  box.addEventListener("click", function (e) {
    var b = e.target.closest("[data-lern]"); if (!b) return;
    var a = b.dataset.lern;
    if (a === "ende") beenden(false);
    else if (a === "zurueck") { if (tut && tut.i > 0) { tut.i--; zeige(); } }
    else weiter();
  });
  // Schritte mit "warte": automatisch weiter, sobald das hervorgehobene Element angetippt wurde
  document.addEventListener("click", function (e) {
    if (!tut) return;
    var s = tut.schritte[tut.i];
    if (s.warte && e.target.closest(s.warte.sel)) { var i = tut.i; setTimeout(function () { if (tut && tut.i === i) weiter(); }, 450); }
  }, true);

  // Startkarte im Reiter "Mehr" und einmaliger Hinweis im Dienstplan
  function startKarte() {
    var z = $("#tab-mitteilungen");
    if (!z || $("#lernKarte")) return;
    var k = document.createElement("div"); k.className = "panel tut-start"; k.id = "lernKarte";
    k.innerHTML = '<h2>🎓 Interaktive Einführung</h2><p class="rg-hint">Lerne Schritt für Schritt, wie der Dienstplan funktioniert. Es wird nichts geändert.</p>' +
      '<div class="tut-btns"><button type="button" class="btn btn-brass btn-small" data-lern-start="start">Einführung starten</button>' +
      '<button type="button" class="btn btn-ghost btn-small hidden" id="lernAdminBtn" data-lern-start="admin">Admin-Einführung</button></div>';
    z.insertBefore(k, z.firstChild);
    k.addEventListener("click", function (e) { var b = e.target.closest("[data-lern-start]"); if (b) starten(b.dataset.lernStart); });
  }
  function hinweis() {
    var seen = false; try { seen = localStorage.getItem("kb_dp_lernen") === "1"; } catch (e) { /* ignorieren */ }
    var z = $("#tab-dienstplan");
    if (seen || !z || $("#lernHinweis")) return;
    var h = document.createElement("div"); h.className = "panel tut-start"; h.id = "lernHinweis";
    h.innerHTML = '<strong>Neu hier?</strong> Starte die kurze interaktive Einführung (ca. 2 Minuten).<div class="tut-btns" style="margin-top:8px"><button type="button" class="btn btn-brass btn-small" data-h="start">🎓 Einführung starten</button><button type="button" class="btn btn-ghost btn-small" data-h="spaeter">Nicht mehr anzeigen</button></div>';
    z.insertBefore(h, z.firstChild);
    h.addEventListener("click", function (e) {
      var b = e.target.closest("[data-h]"); if (!b) return;
      if (b.dataset.h === "start") starten("start");
      else { try { localStorage.setItem("kb_dp_lernen", "1"); } catch (x) { /* ignorieren */ } h.remove(); }
    });
  }
  function pruefeAdmin() { var b = $("#lernAdminBtn"); if (b) b.classList.toggle("hidden", !istAdmin()); }

  document.addEventListener("DOMContentLoaded", function () { startKarte(); });
  // App baut sich nach dem Login auf: regelmäßig prüfen, bis alles da ist
  var n = 0, t = setInterval(function () {
    n++; startKarte(); pruefeAdmin();
    var app = $("#app"); if (app && !app.classList.contains("hidden")) hinweis();
    if (n > 600) clearInterval(t);
  }, 1000);
})();

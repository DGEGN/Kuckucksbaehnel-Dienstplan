// Karte "Weitere Kuckucks-Apps" im Reiter Mitteilungen: Links zu Kassenapp und Fahrgastzähler
const APPS = [
  { name: "Kassenapp", logo: "assets/logo-kasse.png", url: "https://dgegn.github.io/Kuckucksbaehnel-Kasse/", text: "Verkauf, Kassenbuch und Bericht" },
  { name: "Fahrgastzähler", logo: "assets/logo-zaehler.png", url: "https://dgegn.github.io/Kuckucksbaehnel-Fahrgastzaehler/", text: "Fahrgäste je Fahrt zählen" }
];
const ziel = document.getElementById("tab-mitteilungen");
if (ziel && !document.getElementById("weitereAppsBox")) {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const hinweis = ios
    ? "Am iPhone: App in Safari öffnen, dann Teilen → „Zum Home-Bildschirm“."
    : "Am Android-Handy: App in Chrome öffnen, dann Menü (⋮) → „App installieren“ oder „Zum Startbildschirm hinzufügen“.";
  const box = document.createElement("div");
  box.className = "panel"; box.id = "weitereAppsBox";
  box.innerHTML = `<h2>🚂 Weitere Kuckucks-Apps</h2>
    <p class="rg-hint">Öffne die App und füge sie zum Startbildschirm hinzu. Das Installieren geht nur direkt in der jeweiligen App. ${hinweis}</p>` +
    APPS.map((a) => `<a class="btn btn-ghost btn-block" style="margin-top:8px;text-align:left;display:flex;align-items:center;gap:12px" href="${a.url}" target="_blank" rel="noopener"><img src="${a.logo}" alt="" width="56" height="56" style="border-radius:50%;flex:none"><span><strong>${a.name}</strong> öffnen<br><small>${a.text}</small></span></a>`).join("");
  ziel.insertBefore(box, document.getElementById("installBox"));
}

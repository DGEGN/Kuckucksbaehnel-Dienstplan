// Push-Nachrichten zu einem bestimmten Fahrtag (nur für Admins sichtbar).
// Im Dienstplan: Tag antippen -> unten erscheint der Kasten "Push für diesen Fahrtag".
import { getApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, collection, doc, getDoc, getDocs, query, where, addDoc, deleteDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const db = getFirestore(getApp());
const auth = getAuth(getApp());
const STANDORTE = { neustadt: "Neustadt", lambrecht: "Lambrecht", elmstein: "Elmstein" };
const STANDARD_BEDARF = 2;
// Standard-Bedarf je Standort aus den Fahrten des Tages:
// - Elmstein: derzeit kein Personal (Touristinfo übernimmt), hier einstellbar
// - Lambrecht (Regelzüge): eine Person je Zug mit Verkauf (D3, D5)
// - Sonderzug: nur dort Bedarf, wo er laut "standorte" hält
const BEDARF_OHNE_PERSONAL = ["elmstein"];
const BEDARF_LAMBRECHT_ZUEGE = ["d3", "d5"];
function berechneStandardBedarf(standort, fahrten, standard) {
  if (BEDARF_OHNE_PERSONAL.includes(standort)) return 0;
  if (!fahrten.length) return standard;
  const sonderHier = fahrten.some((f) => f.zug === "sonderzug" && (!Array.isArray(f.standorte) || f.standorte.includes(standort)));
  const regel = fahrten.filter((f) => f.zug !== "sonderzug");
  if (standort === "lambrecht") {
    return regel.filter((f) => BEDARF_LAMBRECHT_ZUEGE.includes(f.zug)).length + (sonderHier ? standard : 0);
  }
  return (regel.length || sonderHier) ? standard : 0;
}

const WT = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const ZIEL = document.getElementById("dpTage");
let eingabe = { tag: "", text: "" };

function kurz(tag) {
  const d = new Date(tag + "T12:00:00Z");
  return `${WT[d.getUTCDay()]} ${tag.slice(8)}.${tag.slice(5, 7)}.`;
}
function meldung(t) {
  const x = document.getElementById("toast");
  if (!x) return;
  x.textContent = t; x.classList.add("show");
  setTimeout(() => x.classList.remove("show"), 4500);
}
async function fahrtLabel(tag) {
  try {
    const s = await getDocs(query(collection(db, "fahrten"), where("fahrtag", "==", tag)));
    const f = s.docs.map((d) => d.data()).find((x) => x.fahrtText);
    return f ? String(f.fahrtText) : "";
  } catch (e) { return ""; }
}
async function senden(titel, text) {
  await addDoc(collection(db, "pushAuftraege"), {
    titel: titel.slice(0, 60), text: text.slice(0, 200), status: "offen",
    erstelltVon: auth.currentUser.uid, erstellt: serverTimestamp()
  });
}
async function offeneSenden(tag) {
  const dienste = await getDocs(query(collection(db, "dienste"), where("fahrtag", "==", tag)));
  const luecken = [];
  const tagesFahrten = (await getDocs(query(collection(db, "fahrten"), where("fahrtag", "==", tag)))).docs.map((d) => d.data());
  for (const [st, name] of Object.entries(STANDORTE)) {
    const plan = await getDoc(doc(db, "dienstplan", `${tag}_${st}`));
    const b = plan.exists() && Number.isInteger(plan.data().bedarf) ? plan.data().bedarf : berechneStandardBedarf(st, tagesFahrten, STANDARD_BEDARF);
    const ist = dienste.docs.filter((d) => d.data().standort === st).length;
    if (b - ist > 0) luecken.push(`${name} ${b - ist}`);
  }
  if (!luecken.length) { meldung("Alle Dienste an diesem Tag sind besetzt."); return; }
  const label = await fahrtLabel(tag);
  const titel = `Dienste am ${kurz(tag)} noch offen` + (label ? ` (${label})` : "");
  const text = "Noch gesucht: " + luecken.join(", ") + ". Bitte im Dienstplan eintragen.";
  if (!confirm(`An alle senden?\n\n${titel}\n${text}`)) return;
  await senden(titel, text);
  meldung("Nachricht ist in der Warteschlange.");
}
async function eigeneSenden(tag, text) {
  if (!text.trim()) { meldung("Bitte einen Text eingeben."); return; }
  const label = await fahrtLabel(tag);
  const titel = `Fahrtag ${kurz(tag)}` + (label ? ` (${label})` : "");
  if (!confirm(`An alle senden?\n\n${titel}\n${text.trim()}`)) return;
  await senden(titel, text.trim());
  eingabe = { tag, text: "" };
  const i = document.getElementById("fpText"); if (i) i.value = "";
  meldung("Nachricht ist in der Warteschlange.");
}

// Tag komplett aus dem Kalender nehmen: Bedarf, Einplanungen und Meldungen dieses Tages löschen
async function tagAufraeumen(tag) {
  if (!confirm(`Alles zum ${kurz(tag)} entfernen (Bedarf, eingeplante Personen, Verfügbarkeiten)?\n\nDas kann nicht rückgängig gemacht werden.`)) return;
  let n = 0;
  for (const st of Object.keys(STANDORTE)) {
    try { await deleteDoc(doc(db, "dienstplan", `${tag}_${st}`)); n++; } catch (e) { /* gibt es nicht / keine Berechtigung */ }
  }
  for (const sammlung of ["dienste", "verfuegbarkeit"]) {
    const s = await getDocs(query(collection(db, sammlung), where("fahrtag", "==", tag)));
    for (const d of s.docs) { try { await deleteDoc(d.ref); n++; } catch (e) { /* weiter */ } }
  }
  meldung("Tag bereinigt.");
}

function einfuegen() {
  const knopf = ZIEL.querySelector('[data-dp="einplanen"]');
  const alt = document.getElementById("fpBox");
  if (!knopf) { if (alt) alt.remove(); return; }
  const tag = knopf.dataset.tag;
  const ohneFahrt = !ZIEL.querySelector('[data-dp="fahrt-loeschen"]');
  const schluessel = tag + (ohneFahrt ? "-leer" : "");
  if (alt && alt.dataset.tag === schluessel) return;
  if (alt) alt.remove();
  const box = document.createElement("div");
  box.id = "fpBox"; box.dataset.tag = schluessel;
  box.style.cssText = "margin-top:14px;padding:12px;border:2px solid #b8862b;border-radius:12px;background:#fffaf0";
  box.innerHTML = `
    <strong>📣 Push für diesen Fahrtag (${kurz(tag)})</strong>
    <div style="margin:8px 0"><button type="button" class="btn btn-brass btn-small" id="fpOffen">Offene Dienste melden</button></div>
    <input type="text" id="fpText" maxlength="180" placeholder="Eigene Nachricht zu diesem Tag" style="width:100%;margin-bottom:8px" value="">
    <button type="button" class="btn btn-ghost btn-small" id="fpSend">Eigene Nachricht senden</button>
    ${ohneFahrt ? `<div style="margin-top:12px;padding-top:10px;border-top:1px dashed #b8862b"><small>Dieser Tag hat keine Fahrt mehr, steht aber noch im Kalender.</small><br><button type="button" class="activity-storno-btn" id="fpAufraeumen">🧹 Tag komplett aus dem Kalender entfernen</button></div>` : ""}`;
  ZIEL.appendChild(box);
  const inp = box.querySelector("#fpText");
  if (eingabe.tag === tag) inp.value = eingabe.text;
  inp.addEventListener("input", () => { eingabe = { tag, text: inp.value }; });
  box.querySelector("#fpOffen").addEventListener("click", () => offeneSenden(tag).catch((e) => meldung("Fehler: " + e.message)));
  const au = box.querySelector("#fpAufraeumen");
  if (au) au.addEventListener("click", () => tagAufraeumen(tag).catch((e) => meldung("Fehler: " + e.message)));
  box.querySelector("#fpSend").addEventListener("click", () => eigeneSenden(tag, inp.value).catch((e) => meldung("Fehler: " + e.message)));
}

if (ZIEL) {
  new MutationObserver(() => einfuegen()).observe(ZIEL, { childList: true });
  einfuegen();
}

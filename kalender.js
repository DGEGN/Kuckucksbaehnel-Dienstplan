// Kalender-Export: Die eigenen kommenden Dienste als .ics-Datei für den Handy-Kalender.
// Der Knopf erscheint im Reiter "Mitteilungen". Jeder Dienst hat eine feste Kennung,
// ein erneuter Import aktualisiert die Einträge in der Regel, statt sie doppelt anzulegen.
import { getApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, collection, getDocs, query, where } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const db = getFirestore(getApp());
const auth = getAuth(getApp());
const STANDORTE = { neustadt: "Neustadt", lambrecht: "Lambrecht", elmstein: "Elmstein" };

function meldung(t) {
  const x = document.getElementById("toast");
  if (!x) return;
  x.textContent = t; x.classList.add("show");
  setTimeout(() => x.classList.remove("show"), 4500);
}
const ics = (t) => String(t).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
const zahl = (iso) => iso.replace(/-/g, "");
const heute = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date());
function stempel() { return new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z"); }
function tagPlus(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function baueIcs(dienste) {
  const z = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Kuckucks-Baehnel//Dienstplan//DE", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Kuckucks-Bähnel Dienste"];
  for (const d of dienste) {
    const ort = STANDORTE[d.standort] || d.standort || "";
    z.push("BEGIN:VEVENT", `UID:${d.id}@kuckucksbaehnel-dienstplan`, `DTSTAMP:${stempel()}`);
    const hatZeit = /^\d{2}:\d{2}$/.test(d.von || "");
    if (hatZeit) {
      const ende = /^\d{2}:\d{2}$/.test(d.bis || "") ? d.bis : d.von;
      z.push(`DTSTART:${zahl(d.fahrtag)}T${d.von.replace(":", "")}00`, `DTEND:${zahl(d.fahrtag)}T${ende.replace(":", "")}00`);
    } else {
      z.push(`DTSTART;VALUE=DATE:${zahl(d.fahrtag)}`, `DTEND;VALUE=DATE:${zahl(tagPlus(d.fahrtag, 1))}`);
    }
    z.push(`SUMMARY:${ics("Kassendienst " + ort)}`, `LOCATION:${ics(ort)}`,
      `DESCRIPTION:${ics("Kuckucks-Bähnel – Dienst in " + ort + (d.vertretungGesucht ? " (Vertretung gesucht)" : ""))}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Morgen ist dein Dienst", "TRIGGER:-PT15H", "END:VALARM", "END:VEVENT");
  }
  z.push("END:VCALENDAR");
  return z.join("\r\n") + "\r\n";
}

async function exportieren() {
  const u = auth.currentUser;
  if (!u) return;
  const snap = await getDocs(query(collection(db, "dienste"), where("uid", "==", u.uid)));
  const dienste = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((d) => d.fahrtag >= heute()).sort((a, b) => a.fahrtag.localeCompare(b.fahrtag));
  if (!dienste.length) { meldung("Du bist noch für keinen kommenden Dienst eingeplant."); return; }
  const datei = new File([baueIcs(dienste)], "meine-dienste.ics", { type: "text/calendar" });
  if (navigator.canShare && navigator.canShare({ files: [datei] })) {
    try { await navigator.share({ files: [datei], title: "Meine Dienste" }); return; } catch (e) { if (e && e.name === "AbortError") return; }
  }
  const url = URL.createObjectURL(datei);
  const a = document.createElement("a");
  a.href = url; a.download = "meine-dienste.ics";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  meldung(`${dienste.length} Dienst${dienste.length === 1 ? "" : "e"} als Kalenderdatei gespeichert – zum Hinzufügen öffnen.`);
}

const ziel = document.getElementById("tab-mitteilungen");
if (ziel && !document.getElementById("kalenderBox")) {
  const box = document.createElement("div");
  box.className = "panel"; box.id = "kalenderBox";
  box.innerHTML = `<h2>📆 Dienste im Handy-Kalender</h2>
    <p class="rg-hint">Speichert deine kommenden Dienste als Kalenderdatei (mit Standort und Zeit). Nach Änderungen im Dienstplan die Datei einfach erneut erstellen und öffnen.</p>
    <button type="button" class="btn btn-brass btn-block" id="kalenderBtn">Meine Dienste exportieren (.ics)</button>`;
  ziel.insertBefore(box, document.getElementById("installBox"));
  box.querySelector("#kalenderBtn").addEventListener("click", () => exportieren().catch((e) => meldung("Fehler: " + e.message)));
}

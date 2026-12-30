// =============================================================
// Dienstplan · Kuckucks-Bähnel
// Eigene App für die Dienstplanung (vorher Tab in der Kassenapp).
// Gleiche Firebase-Datenbank wie Fahrgastzählapp und Kassenapp.
// Neu: Registrierung, Push-Benachrichtigungen, Freitext statt "Sonderfahrt".
// =============================================================
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore, collection, doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, orderBy, limit, serverTimestamp, arrayUnion, arrayRemove
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getMessaging, getToken, deleteToken, onMessage, isSupported
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js";

// ---------------------------------------------------------
// TODO: Dieselbe Firebase-Konfiguration wie in der Kassenapp / Fahrgastzählapp.
// (Auch in firebase-messaging-sw.js eintragen!)
// ---------------------------------------------------------
const firebaseConfig = {
  apiKey: "AIzaSyCpfHTMh8zx2hmcxjF-ayIjW0lFtJcBtSM",
  authDomain: "kuckuck-fahrkarten.firebaseapp.com",
  databaseURL: "https://kuckuck-fahrkarten-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "kuckuck-fahrkarten",
  storageBucket: "kuckuck-fahrkarten.firebasestorage.app",
  messagingSenderId: "732559401683",
  appId: "1:732559401683:web:dbfb8ef56c85c73de46a26"
};

// TODO: Firebase-Konsole -> Projekteinstellungen -> Cloud Messaging -> Web-Push-Zertifikate -> Schlüsselpaar erzeugen
const VAPID_KEY = "BHReUL3fgDIVIp-V0RJ9JOt9_x41hspedBS2chjqB1gugk5wD4YdYgVMl15_W5ZvDc4VJrkfSaNac-g3aQI5ap4";

const APP_VERSION = "2026-12-17-v1";
const MUSEUMS_MAIL = /@eisenbahnmuseum-neustadt\.de$/i;

const firebaseApp = initializeApp(firebaseConfig);
const db = getFirestore(firebaseApp);
const auth = getAuth(firebaseApp);

// ---------------------------------------------------------
// Hilfsfunktionen
// ---------------------------------------------------------
const el = (id) => {
  const e = document.getElementById(id);
  if (e) return e;
  console.warn("Element fehlt in index.html:", id);
  return document.createElement("div");
};
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
function formatDateDE(iso) {
  if (!iso) return "–";
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}
function berlinHeute() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
}
function tagPlus(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}
const STANDORT_LABEL = { neustadt: "Neustadt", lambrecht: "Lambrecht", elmstein: "Elmstein" };
const LS_STANDORT = "kb_dienstplan_standort_v1";
const LS_TOKEN = "kb_dienstplan_pushtoken_v1";

const toastEl = el("toast");
let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 3600);
}

// ---------------------------------------------------------
// Bildschirme
// ---------------------------------------------------------
const loginScreen = el("login");
const warteFreigabeScreen = el("warteFreigabe");
const appScreen = el("app");
function showOnly(screen) {
  [loginScreen, warteFreigabeScreen, appScreen].forEach((s) => s.classList.add("hidden"));
  screen.classList.remove("hidden");
}
el("appVersion").textContent = "App-Version " + APP_VERSION;

let currentUid = null;
let currentEmail = "";
let istAdminUser = false;
let registrierungPromise = null;
let appGestartet = false;

onAuthStateChanged(auth, handleAuthState);

async function handleAuthState(user) {
  if (registrierungPromise) { try { await registrierungPromise; } catch (e) { /* Fehler zeigt das Formular */ } }
  if (!user) {
    stoppeAlles();
    currentUid = null;
    showOnly(loginScreen);
    return;
  }
  el("loginBtn").disabled = false;
  setLoginModus(loginModus);
  try {
    let snap = await getDoc(doc(db, "benutzer", user.uid));
    if (!snap.exists() && user.email) {
      // Konto ohne Profil (z. B. anderswo angelegt): Freigabe-Anfrage nachtragen
      try { await setDoc(doc(db, "benutzer", user.uid), { email: user.email, freigegeben: false, angelegt: serverTimestamp() }); } catch (e) { /* ignorieren */ }
      snap = await getDoc(doc(db, "benutzer", user.uid));
    }
    const daten = snap.exists() ? snap.data() : {};
    if (daten.freigegeben !== true) {
      el("warteFreigabeEmail").textContent = user.email || "";
      showOnly(warteFreigabeScreen);
      return;
    }
    currentUid = user.uid;
    currentEmail = user.email || "";
    let admin = false;
    try { admin = (await getDoc(doc(db, "admins", user.uid))).exists(); } catch (e) { /* kein Admin */ }
    istAdminUser = admin;
    // Name aus der Registrierung in den Dienstplan übernehmen
    try {
      const m = await getDoc(doc(db, "mitarbeiter", user.uid));
      if ((!m.exists() || !m.data().name) && daten.name) {
        await setDoc(doc(db, "mitarbeiter", user.uid), { name: String(daten.name).slice(0, 60), email: currentEmail, aktualisiert: serverTimestamp() }, { merge: true });
      }
    } catch (e) { /* Name kann später oben eingetragen werden */ }
    showOnly(appScreen);
    starteApp();
  } catch (err) {
    el("loginError").textContent = "Fehler beim Prüfen der Freischaltung: " + err.message;
    showOnly(loginScreen);
  }
}

// ---------------------------------------------------------
// Anmelden / Registrieren
// ---------------------------------------------------------
let loginModus = "login";
function setLoginModus(modus) {
  loginModus = modus;
  el("loginModusGroup").querySelectorAll(".toggle-btn").forEach((b) => b.classList.toggle("active", b.dataset.modus === modus));
  const reg = modus === "registrieren";
  el("regNameField").classList.toggle("hidden", !reg);
  el("regPasswort2Field").classList.toggle("hidden", !reg);
  el("loginReset").classList.toggle("hidden", reg);
  el("loginBtn").textContent = reg ? "Konto beantragen" : "Anmelden";
  el("loginPassword").autocomplete = reg ? "new-password" : "current-password";
  el("loginHint").textContent = reg
    ? "Nur mit Museums-E-Mail (@eisenbahnmuseum-neustadt.de). Nach der Registrierung muss ein Admin dein Konto freischalten. Das Konto gilt dann auch für Fahrgastzähler und Kassenapp."
    : "Dasselbe Konto wie in Fahrgastzählapp und Kassenapp.";
}
el("loginModusGroup").addEventListener("click", (e) => {
  const b = e.target.closest(".toggle-btn");
  if (b) { el("loginError").textContent = ""; setLoginModus(b.dataset.modus); }
});

function authFehlerText(err) {
  switch (err.code) {
    case "auth/invalid-credential": case "auth/wrong-password": case "auth/user-not-found": return "E-Mail oder Passwort ist falsch.";
    case "auth/email-already-in-use": return "Mit dieser E-Mail gibt es schon ein Konto. Bitte „Anmelden“ wählen (oder Passwort zurücksetzen).";
    case "auth/weak-password": return "Das Passwort ist zu schwach (mindestens 6 Zeichen).";
    case "auth/invalid-email": return "Die E-Mail-Adresse ist ungültig.";
    case "auth/too-many-requests": return "Zu viele Versuche. Bitte später erneut probieren.";
    default: return "Fehler: " + err.message;
  }
}

el("loginBtn").addEventListener("click", async () => {
  const fehler = el("loginError");
  fehler.textContent = "";
  const email = el("loginEmail").value.trim();
  const passwort = el("loginPassword").value;
  if (!email || !passwort) { fehler.textContent = "Bitte E-Mail und Passwort eingeben."; return; }
  if (loginModus === "registrieren") {
    const name = el("regName").value.trim();
    if (!name) { fehler.textContent = "Bitte deinen Vor- und Nachnamen eingeben."; return; }
    if (!MUSEUMS_MAIL.test(email)) { fehler.textContent = "Bitte die Museums-E-Mail (@eisenbahnmuseum-neustadt.de) verwenden."; return; }
    if (passwort.length < 6) { fehler.textContent = "Das Passwort braucht mindestens 6 Zeichen."; return; }
    if (passwort !== el("regPasswort2").value) { fehler.textContent = "Die beiden Passwörter sind nicht gleich."; return; }
    el("loginBtn").disabled = true;
    el("loginBtn").textContent = "Sende…";
    registrierungPromise = (async () => {
      const cred = await createUserWithEmailAndPassword(auth, email, passwort);
      await setDoc(doc(db, "benutzer", cred.user.uid), { email: cred.user.email, freigegeben: false, name: name.slice(0, 60), angelegt: serverTimestamp() });
    })();
    try {
      await registrierungPromise;
    } catch (err) {
      fehler.textContent = authFehlerText(err);
      el("loginBtn").disabled = false;
      setLoginModus("registrieren");
    } finally {
      registrierungPromise = null;
    }
    return;
  }
  el("loginBtn").disabled = true;
  el("loginBtn").textContent = "Melde an…";
  try {
    await signInWithEmailAndPassword(auth, email, passwort);
  } catch (err) {
    el("loginBtn").disabled = false;
    setLoginModus("login");
    fehler.textContent = authFehlerText(err);
  }
});

el("loginReset").addEventListener("click", async () => {
  const email = el("loginEmail").value.trim();
  if (!email) { el("loginError").textContent = "Bitte oben deine E-Mail eingeben."; return; }
  try {
    await sendPasswordResetEmail(auth, email);
    el("loginError").textContent = "";
    showToast("E-Mail zum Zurücksetzen des Passworts wurde gesendet.");
  } catch (err) { el("loginError").textContent = authFehlerText(err); }
});

async function logout() { try { await signOut(auth); } catch (e) { /* ignorieren */ } }
el("warteFreigabeAbmelden").addEventListener("click", logout);
el("logoutBtn").addEventListener("click", logout);
el("warteFreigabePruefen").addEventListener("click", () => { if (auth.currentUser) handleAuthState(auth.currentUser); });

// ---------------------------------------------------------
// Tabs
// ---------------------------------------------------------
const tabbar = el("tabbar");
tabbar.addEventListener("click", (e) => {
  const b = e.target.closest(".tab-btn");
  if (!b) return;
  tabbar.querySelectorAll(".tab-btn").forEach((x) => x.classList.toggle("active", x === b));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === "tab-" + b.dataset.tab));
});

function starteApp() {
  el("tabAdmin").classList.toggle("hidden", !istAdminUser);
  el("tab-admin").classList.toggle("hidden", !istAdminUser);
  el("connStatus").className = "conn-status conn-online";
  el("connStatus").textContent = "live verbunden";
  appGestartet = true;
  starteDienstplan();
  if (istAdminUser) starteAdmin();
  pushInit();
}
function stoppeAlles() {
  appGestartet = false;
  stoppeDienstplan();
  stoppeAdmin();
}

const dpName = el("dpName");
const dpNameSpeichern = el("dpNameSpeichern");
const dpStandortGroup = el("dpStandortGroup");
const dpWarnung = el("dpWarnung");
const dpMeine = el("dpMeine");
const dpVertretung = el("dpVertretung");
const dpTage = el("dpTage");

const DP_STANDARD_BEDARF = 2;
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
function dpStandardBedarf(tag, standort) { return berechneStandardBedarf(standort, dpFahrtDocs.filter((f) => f.fahrtag === tag), DP_STANDARD_BEDARF); }
const DP_GRUNDZUG_SITZE = 300; // Grundzug beim Anlegen einer Fahrt aus dem Dienstplan
const dpKalender = el("dpKalender");
const dpZeitenBox = el("dpZeiten");
const DP_STATUS_TEXT = { kann: "kann", vielleicht: "vielleicht", kannnicht: "kann nicht" };
let dpStandort = null;
let dpUnsubs = [];
let dpMitarbeiter = [];   // {uid, name}
let dpPlaene = {};        // docId -> {fahrtag, standort, bedarf, notiz}
let dpDienste = [];       // {id, fahrtag, standort, uid, name, von, bis, vertretungGesucht}
let dpVerf = [];          // {id, fahrtag, standort, uid, name, status, notiz}
let dpFahrten = {};       // fahrtag -> [zug-Namen]
let dpFahrtDocs = [];     // Fahrten aus der Fahrgastzählapp (mit id, zug, sitzplaetze)
let dpMonat = null;       // 'YYYY-MM' des angezeigten Kalendermonats
let dpAuswahl = null;     // ausgewählter Tag 'YYYY-MM-DD'
let dpZeiten = {};        // Dienstzeiten: id (art_zug_standort) -> {von, bis}
let dpZeitenArt = "regel"; // im Admin-Editor gewählte Fahrtart
const DP_ARTEN = {
  regel: { name: "Regelfahrtag", kurz: "R" },
  wein: { name: "Weinzugfahrt", kurz: "W" },
  nikolaus: { name: "Nikolausfahrt", kurz: "N" },
  sonder: { name: "Sonderfahrt / Freitext", kurz: "S" }
};
let dpSonderOrte = ['neustadt', 'lambrecht', 'elmstein']; // Sonderzug: an welchen Standorten wird kassiert
let dpArtWert = null;   // im Admin-Feld gewählte Art (bleibt beim Neuzeichnen erhalten)
let dpTextWert = null;  // im Admin-Feld eingegebener Freitext (null = noch nicht bearbeitet)
// Freitext einer Fahrt (z. B. "Sommerfest-Sonderzug") – wird im Kalender angezeigt
function dpTagText(tag) {
  const f = dpFahrtDocs.find((x) => x.fahrtag === tag && x.fahrtText);
  return f ? String(f.fahrtText) : "";
}
function dpTagArt(tag) {
  const f = dpFahrtDocs.find((x) => x.fahrtag === tag && DP_ARTEN[x.fahrtart]);
  return f ? f.fahrtart : "regel";
}
// Dienstzeit für einen Tag/Standort: frühester Beginn und spätestes Ende aller Züge des Tages
function dpTagZeit(tag, standort) {
  const art = dpTagArt(tag);
  let von = "", bis = "";
  dpFahrtDocs.filter((f) => f.fahrtag === tag).forEach((f) => {
    const z = dpZeiten[`${art}_${f.zug}_${standort}`];
    if (!z) return;
    if (z.von && (!von || z.von < von)) von = z.von;
    if (z.bis && (!bis || z.bis > bis)) bis = z.bis;
  });
  return { von, bis };
}

function dpWochentag(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("de-DE", { weekday: "long", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}
const DP_ZUG_NAME = { d3: "D3", d4: "D4", d5: "D5", d6: "D6", sonderzug: "Sonderzug" };

function starteDienstplan() {
  stoppeDienstplan();
  try { dpStandort = dpStandort || localStorage.getItem(LS_STANDORT); } catch (e) { /* ignorieren */ }
  if (!STANDORT_LABEL[dpStandort]) dpStandort = "neustadt";
  dpStandortGroup.querySelectorAll(".toggle-btn").forEach((b) => b.classList.toggle("active", b.dataset.standort === dpStandort));
  const heute = berlinHeute().slice(0, 7) + "-01"; // ab Monatsanfang, damit der laufende Monat komplett sichtbar ist
  if (!dpMonat) dpMonat = berlinHeute().slice(0, 7);

  dpUnsubs.push(onSnapshot(collection(db, "mitarbeiter"), (snap) => {
    dpMitarbeiter = snap.docs.map((d) => ({ uid: d.id, name: d.data().name || "" })).filter((m) => m.name)
      .sort((a, b) => a.name.localeCompare(b.name, "de"));
    const ich = dpMitarbeiter.find((m) => m.uid === currentUid);
    if (ich && document.activeElement !== dpName) dpName.value = ich.name;
    renderDienstplan();
  }, () => {}));

  dpUnsubs.push(onSnapshot(query(collection(db, "dienstplan"), where("fahrtag", ">=", heute)), (snap) => {
    dpPlaene = {};
    snap.docs.forEach((d) => { dpPlaene[d.id] = d.data(); });
    renderDienstplan();
  }, () => {}));

  dpUnsubs.push(onSnapshot(query(collection(db, "dienste"), where("fahrtag", ">=", heute)), (snap) => {
    dpDienste = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderDienstplan();
  }, () => {}));

  dpUnsubs.push(onSnapshot(query(collection(db, "verfuegbarkeit"), where("fahrtag", ">=", heute)), (snap) => {
    dpVerf = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderDienstplan();
  }, () => {}));

  dpUnsubs.push(onSnapshot(collection(db, "dienstzeiten"), (snap) => {
    dpZeiten = {};
    snap.docs.forEach((d) => { dpZeiten[d.id] = d.data(); });
    renderDienstplan();
  }, () => {}));

  // Fahrtage aus der Fahrgastzählapp (nur zur Anzeige der Züge und als Tagesvorschlag)
  dpUnsubs.push(onSnapshot(query(collection(db, "fahrten"), where("fahrtag", ">=", heute)), (snap) => {
    dpFahrten = {};
    dpFahrtDocs = [];
    snap.docs.forEach((d) => {
      const x = d.data();
      if (!x.fahrtag) return;
      dpFahrtDocs.push({ id: d.id, ...x });
      (dpFahrten[x.fahrtag] = dpFahrten[x.fahrtag] || []).push(DP_ZUG_NAME[x.zug] || x.zug || "Zug");
    });
    renderDienstplan();
  }, () => {}));
}

function stoppeDienstplan() {
  dpUnsubs.forEach((u) => u && u());
  dpUnsubs = [];
}

dpStandortGroup.addEventListener("click", (e) => {
  const b = e.target.closest(".toggle-btn");
  if (!b) return;
  dpStandort = b.dataset.standort;
  try { localStorage.setItem(LS_STANDORT, dpStandort); } catch (e) { /* ignorieren */ }
  dpStandortGroup.querySelectorAll(".toggle-btn").forEach((x) => x.classList.toggle("active", x === b));
  renderDienstplan();
});

dpNameSpeichern.addEventListener("click", async () => {
  const name = dpName.value.trim();
  if (!name) { showToast("Bitte einen Namen eingeben."); return; }
  try {
    await setDoc(doc(db, "mitarbeiter", currentUid), { name, email: auth.currentUser?.email || "", aktualisiert: serverTimestamp() }, { merge: true });
    showToast("Name gespeichert.");
  } catch (err) { showToast("Fehler: " + err.message); }
});

function dpMeinName() {
  const ich = dpMitarbeiter.find((m) => m.uid === currentUid);
  return (ich && ich.name) || dpName.value.trim();
}

function dpTageFuerStandort(standort) {
  const tage = new Set();
  Object.values(dpPlaene).forEach((p) => { if (p.standort === standort) tage.add(p.fahrtag); });
  dpDienste.forEach((d) => { if (d.standort === standort) tage.add(d.fahrtag); });
  dpVerf.forEach((v) => { if (v.standort === standort) tage.add(v.fahrtag); });
  Object.keys(dpFahrten).forEach((t) => tage.add(t));
  return Array.from(tage).sort();
}

function dpTagStatus(tag) {
  const plan = dpPlaene[`${tag}_${dpStandort}`] || {};
  const bedarf = Number.isInteger(plan.bedarf) ? plan.bedarf : dpStandardBedarf(tag, dpStandort);
  const ist = dpDienste.filter((d) => d.fahrtag === tag && d.standort === dpStandort).length;
  return { bedarf, ist };
}

const DP_MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

function renderDpKalender(heute, fahrtage) {
  const [jahr, monat] = dpMonat.split("-").map(Number);
  const erster = new Date(Date.UTC(jahr, monat - 1, 1));
  const tageImMonat = new Date(Date.UTC(jahr, monat, 0)).getUTCDate();
  const versatz = (erster.getUTCDay() + 6) % 7; // Montag = 0
  const aktuellerMonat = heute.slice(0, 7);
  let zellen = "";
  for (let i = 0; i < versatz; i++) zellen += '<div class="dp-kal-zelle dp-kal-leer"></div>';
  for (let t = 1; t <= tageImMonat; t++) {
    const tag = `${dpMonat}-${String(t).padStart(2, "0")}`;
    const istFahrtag = fahrtage.has(tag);
    const vergangen = tag < heute;
    const zuege = dpFahrten[tag] || [];
    let chip = "";
    if (istFahrtag) {
      const { bedarf, ist } = dpTagStatus(tag);
      const cls = ist < bedarf ? "dp-chip-bad" : ist > bedarf ? "dp-chip-warn" : "dp-chip-ok";
      chip = `<span class="dp-chip ${cls}">${ist}/${bedarf}</span>`;
    }
    const ichDa = dpDienste.some((d) => d.fahrtag === tag && d.standort === dpStandort && d.uid === currentUid);
    const klassen = ["dp-kal-zelle"];
    const art = dpTagArt(tag);
    if (istFahrtag) klassen.push("dp-kal-fahrtag", "dp-art-" + art);
    if (vergangen) klassen.push("dp-kal-vorbei");
    if (tag === heute) klassen.push("dp-kal-heute");
    if (tag === dpAuswahl) klassen.push("dp-kal-gewaehlt");
    zellen += `<button type="button" class="${klassen.join(" ")}" data-dp-tag="${tag}">
      <span class="dp-kal-nr">${t}${ichDa ? ' <span title="Du bist eingeplant">★</span>' : ""}${istFahrtag && fahrtage.has(tag) && dpFahrtDocs.some((x) => x.fahrtag === tag) ? ` <span class="dp-art-badge" title="${DP_ARTEN[art].name}">${DP_ARTEN[art].kurz}</span>` : ""}</span>
      ${zuege.length ? `<span class="dp-kal-zug">🚂 ${escapeHtml(zuege.join(", "))}</span>` : ""}
      ${dpTagText(tag) ? `<span class="dp-kal-text">${escapeHtml(dpTagText(tag))}</span>` : ""}
      ${chip}
    </button>`;
  }
  dpKalender.innerHTML = `<div class="dp-kal-kopf">
      <button type="button" class="btn btn-ghost btn-small" data-dp-monat="-1" ${dpMonat <= aktuellerMonat ? "disabled" : ""}>◀</button>
      <strong>${DP_MONATE[monat - 1]} ${jahr}</strong>
      <button type="button" class="btn btn-ghost btn-small" data-dp-monat="1">▶</button>
    </div>
    <div class="dp-kal-raster">
      ${["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((w) => `<div class="dp-kal-wt">${w}</div>`).join("")}
      ${zellen}
    </div>
    <p class="rg-hint">${Object.values(DP_ARTEN).map((a, i) => `<span class="dp-art-badge dp-leg-${Object.keys(DP_ARTEN)[i]}">${a.kurz}</span> ${a.name}`).join(" · ")}<br>🚂 = Fahrt aus der Fahrgastzählapp · Zahl = eingeplant/Bedarf in ${STANDORT_LABEL[dpStandort]} · ★ = du bist eingeplant</p>`;
}

function renderDpTag(tag, heute) {
  const planId = `${tag}_${dpStandort}`;
  const { bedarf, ist } = dpTagStatus(tag);
  const vergangen = tag < heute;
  const dienste = dpDienste.filter((d) => d.fahrtag === tag && d.standort === dpStandort)
    .sort((a, b) => (a.von || "").localeCompare(b.von || "") || a.name.localeCompare(b.name, "de"));
  const verf = dpVerf.filter((v) => v.fahrtag === tag && v.standort === dpStandort);
  const meineVerf = verf.find((v) => v.uid === currentUid);
  const chipCls = ist < bedarf ? "dp-chip-bad" : ist > bedarf ? "dp-chip-warn" : "dp-chip-ok";
  const eingeplantUids = new Set(dienste.map((d) => d.uid));
  const fahrten = dpFahrtDocs.filter((f) => f.fahrtag === tag).sort((a, b) => (a.zug || "").localeCompare(b.zug || ""));

  const fahrtZeilen = fahrten.length ? fahrten.map((f) => `<li>
      <span class="activity-desc">🚂 ${escapeHtml(DP_ZUG_NAME[f.zug] || f.zug || "Zug")} · ${f.sitzplaetze || 0} Sitzplätze${f.zug === "sonderzug" && Array.isArray(f.standorte) ? " · nur " + f.standorte.map((x) => STANDORT_LABEL[x] || x).join(", ") : ""}${(() => { const z = dpZeiten[`${dpTagArt(tag)}_${f.zug}_${dpStandort}`]; return z && (z.von || z.bis) ? ` · Dienst ${STANDORT_LABEL[dpStandort]}: ${escapeHtml(z.von || "?")}–${escapeHtml(z.bis || "?")}` : ""; })()}</span>
      ${istAdminUser && !vergangen ? `<button type="button" class="btn btn-ghost btn-small" data-dp="sitzplaetze" data-id="${f.id}">Sitzplätze ändern</button>` : ""}
      ${istAdminUser && !vergangen ? `<button type="button" class="activity-storno-btn" data-dp="fahrt-loeschen" data-id="${f.id}">Fahrt löschen</button>` : ""}
    </li>`).join("") : '<li class="activity-empty">Für diesen Tag gibt es noch keine Fahrt in der Fahrgastzählapp.</li>';

  const artAktuell = dpTagArt(tag);
  const artSel = dpArtWert || artAktuell;
  const textSel = dpTextWert !== null ? dpTextWert : dpTagText(tag);
  const fahrtAnlegen = istAdminUser && !vergangen ? `<div class="dp-admin">
      <select id="dpArtWahl" aria-label="Fahrtart">
        ${Object.entries(DP_ARTEN).map(([k, a]) => `<option value="${k}" ${k === artSel ? "selected" : ""}>${a.name}</option>`).join("")}
      </select>
      <input type="text" id="dpTextWahl" class="dp-text-input ${artSel === "sonder" ? "" : "hidden"}" maxlength="40" placeholder="Freitext, z. B. Sommerfest-Sonderzug" value="${escapeHtml(textSel)}" aria-label="Freitext zur Fahrt">
      ${fahrten.length ? `<button type="button" class="btn btn-ghost btn-small" data-dp="art-setzen" data-tag="${tag}">Art/Text übernehmen</button>` : ""}
      <div id="dpSonderOrteBox" class="dp-sonderorte ${artSel === "regel" ? "hidden" : ""}">
        <span class="rg-hint">Sonderzug: Wo wird kassiert?</span>
        ${Object.entries(STANDORT_LABEL).map(([k, v]) => `<label class="check-row"><input type="checkbox" data-sonderort="${k}" ${dpSonderOrte.includes(k) ? "checked" : ""}> ${v}</label>`).join("")}
      </div>
      <button type="button" id="dpAnlegenBtn" class="btn btn-brass btn-small" data-dp="fahrt-anlegen" data-tag="${tag}">${artSel === "regel" ? "+ Fahrtag anlegen (D3, D4, D5, D6)" : "+ Sonderzug anlegen"}</button>
    </div>` : "";

  const dienstZeilen = dienste.length ? dienste.map((d) => `<li>
      <span class="activity-desc">${escapeHtml(d.name)}${d.zug ? " · " + (DP_ZUG_NAME[d.zug] || d.zug) : ""}${d.von ? " · " + escapeHtml(d.von) + (d.bis ? "–" + escapeHtml(d.bis) : "") : ""}${d.vertretungGesucht ? ' <span class="dp-chip dp-chip-warn">Vertretung gesucht</span>' : ""}</span>
      ${!vergangen && d.uid === currentUid ? `<button type="button" class="btn btn-ghost btn-small" data-dp="vertretung" data-id="${d.id}">${d.vertretungGesucht ? "Suche beenden" : "Vertretung suchen"}</button>` : ""}
      ${!vergangen && d.uid !== currentUid && d.vertretungGesucht ? `<button type="button" class="btn btn-brass btn-small" data-dp="uebernehmen" data-id="${d.id}">Übernehmen</button>` : ""}
      ${istAdminUser && !vergangen ? `<button type="button" class="activity-storno-btn" data-dp="entfernen" data-id="${d.id}">Entfernen</button>` : ""}
    </li>`).join("") : '<li class="activity-empty">Noch niemand eingeplant.</li>';

  const verfZeilen = verf.length ? verf.sort((a, b) => a.name.localeCompare(b.name, "de")).map((v) => `<span class="dp-chip dp-v-${v.status}" title="${escapeHtml(v.notiz || "")}">${escapeHtml(v.name)}: ${DP_STATUS_TEXT[v.status] || v.status}${v.notiz ? " ✎" : ""}</span>`).join(" ")
    : '<span class="opt">Noch keine Rückmeldungen.</span>';

  const adminZeile = istAdminUser && !vergangen ? `<div class="dp-admin">
      <select data-dp-person="${planId}">
        <option value="">Person einplanen…</option>
        ${dpMitarbeiter.filter((m) => !eingeplantUids.has(m.uid)).map((m) => {
          const v = verf.find((x) => x.uid === m.uid);
          return `<option value="${m.uid}">${escapeHtml(m.name)}${v ? " (" + DP_STATUS_TEXT[v.status] + ")" : ""}</option>`;
        }).join("")}
      </select>
      <input type="time" data-dp-von="${planId}" title="von (optional)">
      <input type="time" data-dp-bis="${planId}" title="bis (optional)">
      <button type="button" class="btn btn-brass btn-small" data-dp="einplanen" data-tag="${tag}">Einplanen</button>
      <span class="dp-bedarf">Bedarf
        <button type="button" class="sale-step-btn dp-step" data-dp="bedarf" data-tag="${tag}" data-delta="-1">−</button>
        <strong>${bedarf}</strong>
        <button type="button" class="sale-step-btn dp-step" data-dp="bedarf" data-tag="${tag}" data-delta="1">+</button>
      </span>
    </div>` : "";

  // Lambrecht: bei Regelzügen gibt es zwei Dienste (D3 und D5) – man kann einen oder beide übernehmen
  const lambrechtDienste = dpStandort === "lambrecht" && fahrten.some((f) => f.zug === "d3") && fahrten.some((f) => f.zug === "d5");
  const verfMeine = !vergangen ? `<div class="dp-verf-meine">
        <span>Ich:</span>
        ${(lambrechtDienste
          ? [["kann", "d3", "kann: 1. Dienst (D3)"], ["kann", "d5", "kann: 2. Dienst (D5)"], ["kann", "beide", "kann: beide Dienste"], ["vielleicht", "", "vielleicht"], ["kannnicht", "", "kann nicht"]]
          : [["kann", "", "kann"], ["vielleicht", "", "vielleicht"], ["kannnicht", "", "kann nicht"]]
        ).map(([st, dienst, text]) => `<button type="button" class="btn btn-small ${meineVerf && meineVerf.status === st && (!dienst || meineVerf.dienste === dienst) ? "btn-brass" : "btn-ghost"}" data-dp="verf" data-tag="${tag}" data-status="${st}" data-dienst="${dienst}">${text}</button>`).join("")}
        ${meineVerf ? `<button type="button" class="btn btn-ghost btn-small" data-dp="verf-weg" data-tag="${tag}">zurücknehmen</button>` : ""}
      </div>` : "";

  return `<div class="panel dp-tag">
    <div class="panel-head">
      <h2>${dpWochentag(tag)}, ${formatDateDE(tag)}${fahrten.length ? ` <span class="dp-art-badge dp-leg-${artAktuell}">${DP_ARTEN[artAktuell].kurz}</span> <small>${escapeHtml(artAktuell === "sonder" && dpTagText(tag) ? dpTagText(tag) : DP_ARTEN[artAktuell].name)}</small>` : ""}</h2>
      <span class="dp-chip ${chipCls}">${ist}/${bedarf} besetzt · ${STANDORT_LABEL[dpStandort]}</span>
    </div>
    <ul class="dp-liste">${fahrtZeilen}</ul>
    ${fahrtAnlegen}
    <div class="dp-verf-kopf">Dienst Kasse ${STANDORT_LABEL[dpStandort]}</div>
    <ul class="dp-liste">${dienstZeilen}</ul>
    ${adminZeile}
    <div class="dp-verf">
      <div class="dp-verf-kopf">Verfügbarkeit</div>
      <div class="dp-verf-liste">${verfZeilen}</div>
      ${verfMeine}
    </div>
  </div>`;
}

function renderDpZeiten() {
  const box = dpZeitenBox;
  box.classList.toggle("hidden", !istAdminUser);
  if (!istAdminUser) return;
  if (box.contains(document.activeElement) && document.activeElement.tagName === "INPUT") return; // Eingabe nicht überschreiben
  box.innerHTML = `<details class="panel"><summary><strong>Dienstzeiten festlegen</strong> (${STANDORT_LABEL[dpStandort]})</summary>
    <p class="rg-hint">Je Fahrtart und Zug. Beim Einplanen (auch automatisch bei „Kann") werden diese Zeiten übernommen.</p>
    <div class="dp-admin"><select id="dpZeitenArtWahl" aria-label="Fahrtart">
      ${Object.entries(DP_ARTEN).map(([k, a]) => `<option value="${k}" ${k === dpZeitenArt ? "selected" : ""}>${a.name}</option>`).join("")}
    </select></div>
    <ul class="dp-liste">${Object.entries(DP_ZUG_NAME).map(([zug, name]) => {
      const z = dpZeiten[`${dpZeitenArt}_${zug}_${dpStandort}`] || {};
      return `<li><span class="activity-desc">${name}</span>
        <input type="time" data-zv="${zug}" value="${escapeHtml(z.von || "")}" title="von"> –
        <input type="time" data-zb="${zug}" value="${escapeHtml(z.bis || "")}" title="bis"></li>`;
    }).join("")}</ul>
    <button type="button" class="btn btn-brass btn-small" data-dp="zeiten-speichern">Speichern</button>
  </details>`;
}
dpZeitenBox.addEventListener("change", (e) => {
  if (e.target.id === "dpZeitenArtWahl") { dpZeitenArt = e.target.value; document.activeElement.blur(); renderDpZeiten(); }
});

function renderDienstplan() {
  if (!dpStandort || !appGestartet) return;
  const heute = berlinHeute();
  const meinName = dpMeinName();
  if (!dpMonat) dpMonat = heute.slice(0, 7);

  // ---- Meine Dienste (alle Standorte, kommende Tage)
  const meine = dpDienste.filter((d) => d.uid === currentUid && d.fahrtag >= heute).sort((a, b) => a.fahrtag.localeCompare(b.fahrtag));
  dpMeine.innerHTML = meine.length ? meine.map((d) => `<li>
      <span class="dp-datum">${dpWochentag(d.fahrtag).slice(0, 2)}., ${formatDateDE(d.fahrtag)}</span>
      <span class="activity-desc">${STANDORT_LABEL[d.standort] || d.standort}${d.von ? " · " + escapeHtml(d.von) + (d.bis ? "–" + escapeHtml(d.bis) : "") : ""}${d.vertretungGesucht ? ' · <strong class="dp-chip dp-chip-warn">Vertretung gesucht</strong>' : ""}</span>
      <button type="button" class="btn btn-ghost btn-small" data-dp="vertretung" data-id="${d.id}">${d.vertretungGesucht ? "Suche beenden" : "Vertretung suchen"}</button>
    </li>`).join("") : '<li class="activity-empty">Du bist noch nicht eingeplant.</li>';

  // ---- Offene Vertretungen (alle Standorte)
  const offen = dpDienste.filter((d) => d.vertretungGesucht && d.fahrtag >= heute).sort((a, b) => a.fahrtag.localeCompare(b.fahrtag));
  dpVertretung.innerHTML = offen.length ? offen.map((d) => `<li>
      <span class="dp-datum">${dpWochentag(d.fahrtag).slice(0, 2)}., ${formatDateDE(d.fahrtag)}</span>
      <span class="activity-desc">${STANDORT_LABEL[d.standort] || d.standort} · bisher ${escapeHtml(d.name)}</span>
      ${d.uid === currentUid ? '<span class="activity-time">dein Dienst</span>' : `<button type="button" class="btn btn-brass btn-small" data-dp="uebernehmen" data-id="${d.id}">Übernehmen</button>`}
    </li>`).join("") : '<li class="activity-empty">Aktuell sucht niemand eine Vertretung.</li>';

  // ---- Kalender + gewählter Tag
  const fahrtage = new Set(dpTageFuerStandort(dpStandort));
  if (!dpAuswahl) {
    const naechster = Array.from(fahrtage).sort().find((t) => t >= heute);
    if (naechster) { dpAuswahl = naechster; dpMonat = naechster.slice(0, 7); }
  }
  renderDpKalender(heute, fahrtage);
  renderDpZeiten();
  if (!(document.activeElement && document.activeElement.id === "dpTextWahl")) dpTage.innerHTML = dpAuswahl ? renderDpTag(dpAuswahl, heute)
    : '<div class="panel"><p class="activity-empty">Tippe im Kalender auf einen Tag.' + (istAdminUser ? " Admins können dort eine Fahrt anlegen." : "") + "</p></div>";

  const unterbesetzt = Array.from(fahrtage).filter((t) => t >= heute).filter((t) => { const s = dpTagStatus(t); return s.ist < s.bedarf; }).length;
  const warn = [];
  if (!meinName) warn.push("Bitte oben deinen Namen eintragen und speichern, damit du eingeplant werden kannst.");
  if (unterbesetzt) warn.push(`${unterbesetzt} kommende${unterbesetzt === 1 ? "r Fahrtag ist" : " Fahrtage sind"} in ${STANDORT_LABEL[dpStandort]} noch unterbesetzt.`);
  dpWarnung.classList.toggle("hidden", !warn.length);
  dpWarnung.innerHTML = warn.map((w) => "⚠️ " + escapeHtml(w)).join("<br>");
}

// ---- Aktionen (Event-Delegation für den ganzen Tab)
el("main").addEventListener("click", async (e) => {
  const monatBtn = e.target.closest("[data-dp-monat]");
  if (monatBtn && !monatBtn.disabled) {
    const [j, m] = dpMonat.split("-").map(Number);
    const d = new Date(Date.UTC(j, m - 1 + Number(monatBtn.dataset.dpMonat), 1));
    dpMonat = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    renderDienstplan();
    return;
  }
  const tagBtn = e.target.closest("[data-dp-tag]");
  if (tagBtn) { dpAuswahl = tagBtn.dataset.dpTag; dpArtWert = null; dpTextWert = null; renderDienstplan(); return; }
  const btn = e.target.closest("[data-dp]");
  if (!btn) return;
  const aktion = btn.dataset.dp;
  const tag = btn.dataset.tag;
  try {
    if (aktion === "verf" || aktion === "verf-weg") {
      const name = dpMeinName();
      if (!name) { showToast("Bitte zuerst oben deinen Namen speichern."); return; }
      const id = `${tag}_${dpStandort}_${currentUid}`;
      const autoId = `auto_${id}`;
      const autoIds = [autoId, `${autoId}_d3`, `${autoId}_d5`];
      const autoWeg = async (behalte = []) => {
        for (const aid of autoIds) {
          if (behalte.includes(aid)) continue;
          const a = dpDienste.find((d) => d.id === aid && d.auto === true && d.uid === currentUid);
          if (a) await deleteDoc(doc(db, "dienste", aid));
        }
      };
      if (aktion === "verf-weg") { await deleteDoc(doc(db, "verfuegbarkeit", id)); await autoWeg(); return; }
      let notiz = "";
      if (btn.dataset.status !== "kann") notiz = (prompt("Optionaler Hinweis (z. B. ab 12 Uhr möglich) – leer lassen für keinen:") || "").trim().slice(0, 100);
      const wahl = btn.dataset.dienst || ""; // Lambrecht: "d3", "d5" oder "beide"
      await setDoc(doc(db, "verfuegbarkeit", id), { fahrtag: tag, standort: dpStandort, uid: currentUid, name, status: btn.dataset.status, ...(wahl ? { dienste: wahl } : {}), notiz, aktualisiert: serverTimestamp() });
      // „Kann" = wird automatisch eingeplant; jede andere Antwort nimmt die automatische Einplanung zurück
      if (btn.dataset.status === "kann") {
        const manuell = dpDienste.some((d) => d.fahrtag === tag && d.standort === dpStandort && d.uid === currentUid && !autoIds.includes(d.id));
        if (!manuell) {
          const gewuenscht = wahl === "d3" ? ["d3"] : wahl === "d5" ? ["d5"] : wahl === "beide" ? ["d3", "d5"] : [null];
          const behalte = gewuenscht.map((z) => (z ? `${autoId}_${z}` : autoId));
          await autoWeg(behalte); // z. B. von „beide“ auf nur „D3“ gewechselt
          let neu = 0;
          for (const z of gewuenscht) {
            const aid = z ? `${autoId}_${z}` : autoId;
            if (dpDienste.some((d) => d.id === aid)) continue;
            const zeit = z ? (dpZeiten[`${dpTagArt(tag)}_${z}_${dpStandort}`] || {}) : dpTagZeit(tag, dpStandort);
            await setDoc(doc(db, "dienste", aid), { fahrtag: tag, standort: dpStandort, uid: currentUid, name, ...(z ? { zug: z } : {}), von: zeit.von || "", bis: zeit.bis || "", vertretungGesucht: false, auto: true, erstelltVon: currentUid, erstellt: serverTimestamp() });
            neu += 1;
          }
          if (neu) showToast(gewuenscht.length > 1 ? "Du bist für beide Dienste eingeplant." : "Du bist eingeplant.");
        }
      } else {
        await autoWeg();
      }
    } else if (aktion === "fahrt-anlegen" && istAdminUser) {
      // Regelfahrtag: immer alle vier Züge. Alle anderen Fahrtarten: nur ein Sonderzug.
      const art = el("dpArtWahl").value;
      const zuege = art === "regel" ? ["d3", "d4", "d5", "d6"] : ["sonderzug"];
      let sonderOrte = null;
      if (art !== "regel") {
        sonderOrte = Array.from(dpTage.querySelectorAll("[data-sonderort]:checked")).map((c) => c.dataset.sonderort);
        if (!sonderOrte.length) { showToast("Bitte mindestens einen Standort für den Sonderzug wählen."); return; }
      }
      let neu = 0;
      for (const zug of zuege) {
        const fahrtRef2 = doc(db, "fahrten", `${tag}_${zug}`);
        if ((await getDoc(fahrtRef2)).exists()) continue;
        await setDoc(fahrtRef2, {
          ...(sonderOrte ? { standorte: sonderOrte } : {}),
          fahrtag: tag, zug, sitzplaetze: DP_GRUNDZUG_SITZE,
          einzelperson: 0, familien: 0, gruppen: 0, wagen: [],
          fahrtart: art,
          fahrtText: art === "sonder" ? el("dpTextWahl").value.trim().slice(0, 40) : "",
          erstellt: serverTimestamp(), aktualisiert: serverTimestamp()
        });
        neu += 1;
      }
      if (!neu) { showToast("Diese Fahrt gibt es schon."); return; }
      // alle Fahrten eines Tages haben dieselbe Art
      const neuText = el("dpArtWahl").value === "sonder" ? el("dpTextWahl").value.trim().slice(0, 40) : "";
      for (const f of dpFahrtDocs.filter((x) => x.fahrtag === tag && (x.fahrtart !== el("dpArtWahl").value || (x.fahrtText || "") !== neuText))) {
        await updateDoc(doc(db, "fahrten", f.id), { fahrtart: el("dpArtWahl").value, fahrtText: neuText });
      }
      dpArtWert = null; dpTextWert = null;
      const planId = `${tag}_${dpStandort}`;
      showToast(neu > 1 ? `Fahrtag angelegt (${neu} Züge, je ${DP_GRUNDZUG_SITZE} Sitzplätze).` : `Fahrt angelegt (${DP_GRUNDZUG_SITZE} Sitzplätze).`);
    } else if (aktion === "fahrt-loeschen" && istAdminUser) {
      const f = dpFahrtDocs.find((x) => x.id === btn.dataset.id);
      if (!f) return;
      const gezaehlt = (f.einzelperson || 0) + (f.familien || 0) + (f.gruppen || 0);
      const text = `Fahrt ${DP_ZUG_NAME[f.zug] || f.zug} am ${formatDateDE(f.fahrtag)} wirklich löschen?`
        + (gezaehlt > 0 ? `\n\nACHTUNG: In der Fahrgastzählapp sind für diese Fahrt schon Fahrgäste gezählt. Diese Zählung geht verloren.` : "")
        + "\n\nDas kann nicht rückgängig gemacht werden.";
      if (!confirm(text)) return;
      await deleteDoc(doc(db, "fahrten", f.id));
      showToast("Fahrt gelöscht.");
    } else if (aktion === "art-setzen" && istAdminUser) {
      const art = el("dpArtWahl").value;
      const text = art === "sonder" ? el("dpTextWahl").value.trim().slice(0, 40) : "";
      for (const f of dpFahrtDocs.filter((x) => x.fahrtag === tag)) {
        await updateDoc(doc(db, "fahrten", f.id), { fahrtart: art, fahrtText: text, aktualisiert: serverTimestamp() });
      }
      dpArtWert = null; dpTextWert = null;
      showToast("Fahrtart: " + (text || DP_ARTEN[art].name));
    } else if (aktion === "zeiten-speichern" && istAdminUser) {
      const art = dpZeitenArt;
      for (const zug of Object.keys(DP_ZUG_NAME)) {
        const v = el("dpZeiten").querySelector(`input[data-zv="${zug}"]`).value;
        const b = el("dpZeiten").querySelector(`input[data-zb="${zug}"]`).value;
        const zid = `${art}_${zug}_${dpStandort}`;
        if (!v && !b) { if (dpZeiten[zid]) await deleteDoc(doc(db, "dienstzeiten", zid)); continue; }
        await setDoc(doc(db, "dienstzeiten", zid), { fahrtart: art, zug, standort: dpStandort, von: v, bis: b });
      }
      showToast("Dienstzeiten gespeichert.");
    } else if (aktion === "sitzplaetze" && istAdminUser) {
      const f = dpFahrtDocs.find((x) => x.id === btn.dataset.id);
      if (!f) return;
      const eingabe = prompt(`Sitzplätze für ${DP_ZUG_NAME[f.zug] || f.zug} am ${formatDateDE(f.fahrtag)}:`, String(f.sitzplaetze || DP_GRUNDZUG_SITZE));
      if (eingabe === null) return;
      const n = parseInt(eingabe, 10);
      if (!(n > 0 && n <= 2000)) { showToast("Bitte eine gültige Zahl eingeben."); return; }
      await updateDoc(doc(db, "fahrten", f.id), { sitzplaetze: n, aktualisiert: serverTimestamp() });
      showToast("Sitzplätze geändert.");
    } else if (aktion === "vertretung") {
      const d = dpDienste.find((x) => x.id === btn.dataset.id);
      if (d) await updateDoc(doc(db, "dienste", d.id), { vertretungGesucht: !d.vertretungGesucht });
    } else if (aktion === "uebernehmen") {
      const d = dpDienste.find((x) => x.id === btn.dataset.id);
      const name = dpMeinName();
      if (!d) return;
      if (!name) { showToast("Bitte zuerst oben deinen Namen speichern."); return; }
      if (dpDienste.some((x) => x.fahrtag === d.fahrtag && x.standort === d.standort && x.uid === currentUid)) { showToast("Du bist an diesem Tag hier schon eingeplant."); return; }
      if (!confirm(`Dienst am ${formatDateDE(d.fahrtag)} in ${STANDORT_LABEL[d.standort] || d.standort} von ${d.name} übernehmen?`)) return;
      await updateDoc(doc(db, "dienste", d.id), { uid: currentUid, name, vertretungGesucht: false, uebernommenVon: d.name });
      showToast("Dienst übernommen.");
    } else if (aktion === "entfernen" && istAdminUser) {
      if (confirm("Person aus dem Dienst entfernen?")) await deleteDoc(doc(db, "dienste", btn.dataset.id));
    } else if (aktion === "einplanen" && istAdminUser) {
      const planId = `${tag}_${dpStandort}`;
      const sel = el("tab-dienstplan").querySelector(`select[data-dp-person="${planId}"]`);
      const person = dpMitarbeiter.find((m) => m.uid === (sel && sel.value));
      if (!person) { showToast("Bitte eine Person wählen."); return; }
      const von = el("tab-dienstplan").querySelector(`input[data-dp-von="${planId}"]`).value || dpTagZeit(tag, dpStandort).von;
      const bis = el("tab-dienstplan").querySelector(`input[data-dp-bis="${planId}"]`).value || dpTagZeit(tag, dpStandort).bis;
      await addDoc(collection(db, "dienste"), {
        fahrtag: tag, standort: dpStandort, uid: person.uid, name: person.name,
        von: von || "", bis: bis || "", vertretungGesucht: false, erstelltVon: currentUid, erstellt: serverTimestamp()
      });
      await setDoc(doc(db, "dienstplan", planId), { fahrtag: tag, standort: dpStandort, bedarf: (dpPlaene[planId] && dpPlaene[planId].bedarf) ?? dpStandardBedarf(tag, dpStandort) }, { merge: true });
    } else if (aktion === "bedarf" && istAdminUser) {
      const planId = `${tag}_${dpStandort}`;
      const alt = (dpPlaene[planId] && Number.isInteger(dpPlaene[planId].bedarf)) ? dpPlaene[planId].bedarf : dpStandardBedarf(tag, dpStandort);
      const neu = Math.max(0, Math.min(30, alt + Number(btn.dataset.delta)));
      await setDoc(doc(db, "dienstplan", planId), { fahrtag: tag, standort: dpStandort, bedarf: neu }, { merge: true });
    }
  } catch (err) {
    showToast("Fehler: " + err.message);
  }
});



// Art/Freitext im Admin-Feld merken und Textfeld ein-/ausblenden
dpTage.addEventListener("change", (e) => {
  if (e.target.id === "dpArtWahl") {
    dpArtWert = e.target.value;
    el("dpTextWahl").classList.toggle("hidden", dpArtWert !== "sonder");
    el("dpSonderOrteBox").classList.toggle("hidden", dpArtWert === "regel");
    el("dpAnlegenBtn").textContent = dpArtWert === "regel" ? "+ Fahrtag anlegen (D3, D4, D5, D6)" : "+ Sonderzug anlegen";
  }
  if (e.target.dataset && e.target.dataset.sonderort) {
    const k = e.target.dataset.sonderort;
    dpSonderOrte = e.target.checked ? [...new Set([...dpSonderOrte, k])] : dpSonderOrte.filter((x) => x !== k);
  }
});
dpTage.addEventListener("input", (e) => { if (e.target.id === "dpTextWahl") dpTextWert = e.target.value; });


// ===========================================================
// ADMIN: Freigaben neuer Nutzer + Push-Nachrichten
// ===========================================================
let adminUnsubs = [];
let offeneNutzer = [];
let pushAuftraege = [];

function stoppeAdmin() {
  adminUnsubs.forEach((u) => u && u());
  adminUnsubs = [];
  offeneNutzer = [];
  pushAuftraege = [];
}

function starteAdmin() {
  stoppeAdmin();
  adminUnsubs.push(onSnapshot(query(collection(db, "benutzer"), where("freigegeben", "==", false)), (snap) => {
    offeneNutzer = snap.docs.map((d) => ({ uid: d.id, ...d.data() }))
      .sort((a, b) => String(a.email || "").localeCompare(String(b.email || "")));
    renderFreigaben();
  }, (err) => showToast("Nutzerliste: " + err.message)));
  adminUnsubs.push(onSnapshot(query(collection(db, "pushAuftraege"), orderBy("erstellt", "desc"), limit(8)), (snap) => {
    pushAuftraege = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderPushAuftraege();
  }, () => {}));
}

function renderFreigaben() {
  const n = offeneNutzer.length;
  const badge = el("tabAdminBadge");
  badge.textContent = String(n);
  badge.classList.toggle("hidden", !n);
  el("freigabenListe").innerHTML = n ? offeneNutzer.map((u) => `<li>
      <span class="activity-desc"><strong>${escapeHtml(u.name || "(kein Name)")}</strong><br><small>${escapeHtml(u.email || "")}</small></span>
      <button type="button" class="btn btn-brass btn-small" data-admin="freigeben" data-uid="${u.uid}">Freischalten</button>
    </li>`).join("") : '<li class="activity-empty">Keine offenen Anfragen.</li>';
}

function renderPushAuftraege() {
  el("pushVerlauf").innerHTML = pushAuftraege.length ? pushAuftraege.map((p) => {
    const wann = p.erstellt && p.erstellt.toDate ? new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(p.erstellt.toDate()) : "";
    const status = p.status === "gesendet" ? `gesendet an ${p.anzahl ?? 0} Gerät${p.anzahl === 1 ? "" : "e"}` : "wartet auf Versand (bis zu ca. 10 Min.)";
    return `<li><span class="activity-desc"><strong>${escapeHtml(p.titel || "")}</strong> – ${escapeHtml(p.text || "")}<br><small>${wann} · ${status}</small></span></li>`;
  }).join("") : '<li class="activity-empty">Noch nichts gesendet.</li>';
}

// Text für „Dienste noch offen“ aus den Kalenderdaten der nächsten Tage
function offeneDiensteText(tageVoraus) {
  const heute = berlinHeute();
  const bis = tagPlus(heute, tageVoraus);
  const tage = Array.from(new Set(dpFahrtDocs.map((f) => f.fahrtag))).filter((t) => t >= heute && t <= bis).sort();
  const zeilen = [];
  tage.forEach((tag) => {
    const luecken = Object.keys(STANDORT_LABEL).map((st) => {
      const plan = dpPlaene[`${tag}_${st}`] || {};
      const bedarf = Number.isInteger(plan.bedarf) ? plan.bedarf : dpStandardBedarf(tag, st);
      const ist = dpDienste.filter((d) => d.fahrtag === tag && d.standort === st).length;
      return bedarf - ist > 0 ? `${STANDORT_LABEL[st]} ${bedarf - ist}` : null;
    }).filter(Boolean);
    if (luecken.length) zeilen.push(`${dpWochentag(tag).slice(0, 2)} ${tag.slice(8)}.${tag.slice(5, 7)}.: ${luecken.join(", ")}`);
  });
  return zeilen;
}

el("tab-admin").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-admin]");
  if (!b || !istAdminUser) return;
  try {
    if (b.dataset.admin === "freigeben") {
      const u = offeneNutzer.find((x) => x.uid === b.dataset.uid);
      if (!u) return;
      await updateDoc(doc(db, "benutzer", u.uid), { freigegeben: true, aktualisiert: serverTimestamp() });
      if (u.name) await setDoc(doc(db, "mitarbeiter", u.uid), { name: String(u.name).slice(0, 60), email: u.email || "", aktualisiert: serverTimestamp() }, { merge: true });
      showToast((u.name || u.email) + " ist freigeschaltet.");
    } else if (b.dataset.admin === "push-senden") {
      const titel = el("pushTitel").value.trim();
      const text = el("pushText").value.trim();
      if (!titel || !text) { showToast("Bitte Titel und Text eingeben."); return; }
      if (!confirm(`Diese Nachricht an alle freigegebenen Nutzer senden?\n\n${titel}\n${text}`)) return;
      await addDoc(collection(db, "pushAuftraege"), { titel: titel.slice(0, 60), text: text.slice(0, 200), status: "offen", erstelltVon: currentUid, erstellt: serverTimestamp() });
      el("pushTitel").value = ""; el("pushText").value = "";
      showToast("Nachricht ist in der Warteschlange und geht in wenigen Minuten raus.");
    } else if (b.dataset.admin === "push-offene") {
      const zeilen = offeneDiensteText(14);
      if (!zeilen.length) { showToast("In den nächsten 14 Tagen sind alle Dienste besetzt."); return; }
      const text = zeilen.join("\n").slice(0, 200);
      if (!confirm("Diese Erinnerung an alle senden?\n\nDienste noch offen\n" + text)) return;
      await addDoc(collection(db, "pushAuftraege"), { titel: "Dienste noch offen", text, status: "offen", erstelltVon: currentUid, erstellt: serverTimestamp() });
      showToast("Erinnerung ist in der Warteschlange.");
    }
  } catch (err) { showToast("Fehler: " + err.message); }
});

// ===========================================================
// PUSH-BENACHRICHTIGUNGEN (Empfang auf diesem Gerät)
// ===========================================================
let messaging = null;
const istIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const istInstalliert = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

async function pushMoeglich() {
  try { return "Notification" in window && "serviceWorker" in navigator && (await isSupported()); } catch (e) { return false; }
}

async function holeToken() {
  const reg = await navigator.serviceWorker.register("./firebase-messaging-sw.js");
  await navigator.serviceWorker.ready;
  if (!messaging) messaging = getMessaging(firebaseApp);
  return getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
}

async function tokenSpeichern(token) {
  const m = dpMitarbeiter.find((x) => x.uid === currentUid);
  // Alte Tokens (neu installierte Apps, gelöschte Browserdaten) häufen sich an: nur die letzten 7 behalten
  const ref = doc(db, "pushTokens", currentUid);
  let alt = [];
  try { const sn = await getDoc(ref); if (sn.exists()) alt = (sn.data().tokens || []).filter((t) => t !== token); } catch (e) { /* ignorieren */ }
  await setDoc(ref, {
    tokens: [...alt.slice(-7), token], name: (m && m.name) || "", email: currentEmail, aktualisiert: serverTimestamp()
  }, { merge: true });
  try { localStorage.setItem(LS_TOKEN, token); } catch (e) { /* ignorieren */ }
}

async function pushAktivieren() {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") { showToast("Nicht erlaubt. Status des Browsers: " + perm + ". (granted = erlaubt, default = Abfrage nicht beantwortet, denied = abgelehnt)"); renderPushStatus(); return; }
  const token = await holeToken();
  if (!token) throw new Error("Kein Token erhalten (VAPID-Schlüssel prüfen).");
  await tokenSpeichern(token);
  showToast("Benachrichtigungen sind aktiv.");
  renderPushStatus();
}

async function pushDeaktivieren() {
  let token = null;
  try { token = localStorage.getItem(LS_TOKEN); } catch (e) { /* ignorieren */ }
  try {
    if (token) await updateDoc(doc(db, "pushTokens", currentUid), { tokens: arrayRemove(token), aktualisiert: serverTimestamp() });
    if (!messaging) messaging = getMessaging(firebaseApp);
    await deleteToken(messaging);
  } catch (e) { /* Gerät trotzdem abmelden */ }
  try { localStorage.removeItem(LS_TOKEN); } catch (e) { /* ignorieren */ }
  showToast("Benachrichtigungen sind aus.");
  renderPushStatus();
}

async function renderPushStatus() {
  const box = el("pushStatus");
  const knopf = el("pushToggleBtn");
  let token = null;
  try { token = localStorage.getItem(LS_TOKEN); } catch (e) { /* ignorieren */ }
  const moeglich = await pushMoeglich();
  knopf.classList.remove("hidden");
  if (istIOS && !istInstalliert) {
    box.innerHTML = "⚠️ Auf dem iPhone/iPad funktionieren Benachrichtigungen nur, wenn die App zum <strong>Home-Bildschirm</strong> hinzugefügt wurde (Teilen → „Zum Home-Bildschirm“). Danach die App von dort öffnen und hier aktivieren.";
    knopf.classList.add("hidden");
  } else if (!moeglich) {
    box.textContent = "⚠️ Dieser Browser unterstützt keine Push-Benachrichtigungen. Auf dem Handy bitte Chrome (Android) oder Safari mit Home-Bildschirm-App (iPhone) nutzen.";
    knopf.classList.add("hidden");
  } else if (Notification.permission === "denied") {
    box.textContent = "⛔ Benachrichtigungen sind in den Browser-/Handy-Einstellungen für diese Seite blockiert. Bitte dort erlauben und die Seite neu laden.";
    knopf.classList.add("hidden");
  } else if (token && Notification.permission === "granted") {
    box.textContent = "✅ Auf diesem Gerät aktiv.";
    knopf.textContent = "Benachrichtigungen ausschalten";
    knopf.dataset.aktion = "aus";
  } else {
    box.textContent = "Auf diesem Gerät noch nicht aktiviert.";
    knopf.textContent = "🔔 Benachrichtigungen einschalten";
    knopf.dataset.aktion = "an";
  }
}

el("pushToggleBtn").addEventListener("click", async () => {
  try {
    if (el("pushToggleBtn").dataset.aktion === "aus") await pushDeaktivieren();
    else await pushAktivieren();
  } catch (err) { showToast("Fehler: " + err.message); }
});

async function pushInit() {
  await renderPushStatus();
  if (!(await pushMoeglich())) return;
  // Schon erlaubt: Token still auffrischen und Nachrichten im geöffneten Fenster anzeigen
  if (Notification.permission === "granted") {
    try {
      const token = await holeToken();
      if (token) await tokenSpeichern(token);
      onMessage(messaging, (payload) => {
        const n = payload.notification || {};
        showToast((n.title ? n.title + ": " : "") + (n.body || ""));
      });
    } catch (e) { console.warn("Push-Token:", e); }
    renderPushStatus();
  }
}

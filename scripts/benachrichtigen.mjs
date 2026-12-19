// Läuft alle paar Minuten in GitHub Actions (siehe .github/workflows/dienst-benachrichtigung.yml).
// 1) Admin-Nachrichten aus der Warteschlange (pushAuftraege) versenden
// 2) Vertretungssuche: sobald jemand Ersatz sucht, geht eine Nachricht an alle anderen
// 3) Einmal täglich (8–20 Uhr): Fahrtage in 7 und in 2 Tagen prüfen und bei unbesetzten Diensten erinnern
// 4) Einmal täglich: jede eingeplante Person wird 7 Tage vorher und am Vortag an ihren Dienst erinnert
import admin from "firebase-admin";

const ERINNERUNGEN = [                  // Erinnerungen an unbesetzte Dienste: Tage vor dem Fahrtag
  { tage: 7, key: "erinnerung" },
  { tage: 2, key: "erinnerung2" }
];
const ERINNERUNG_AB_UHR = 8;            // frühestens ab dieser Uhrzeit (Berlin)
const ERINNERUNG_BIS_UHR = 20;          // und nicht nach dieser Uhrzeit
const STANDARD_BEDARF = 2;              // wie in der App: Sollbesetzung je Standort, wenn nichts eingestellt ist
const STANDORTE = { neustadt: "Neustadt", lambrecht: "Lambrecht", elmstein: "Elmstein" };
const ART_NAME = { regel: "Regelfahrtag", wein: "Weinzugfahrt", nikolaus: "Nikolausfahrt", sonder: "Sonderfahrt" };
const APP_URL = process.env.APP_URL || "https://dgegn.github.io/Kuckucksbaehnel-Dienstplan/";

export function berlin(date = new Date()) {
  const teile = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23"
  }).formatToParts(date).map((p) => [p.type, p.value]));
  return { tag: `${teile.year}-${teile.month}-${teile.day}`, stunde: Number(teile.hour) };
}
export function tagPlus(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
const WOCHENTAG = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
export function kurzDatum(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${WOCHENTAG[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${String(d).padStart(2, "0")}.${String(m).padStart(2, "0")}.`;
}

// Standard-Bedarf je Standort aus den Fahrten des Tages (wie in der App, wenn kein Bedarf eingestellt ist):
// - Elmstein: derzeit kein Personal (Touristinfo übernimmt)
// - Lambrecht (Regelzüge): eine Person je Zug mit Verkauf (D3, D5)
// - Sonderzug: nur dort Bedarf, wo er laut "standorte" hält
const BEDARF_OHNE_PERSONAL = ["elmstein"];
const BEDARF_LAMBRECHT_ZUEGE = ["d3", "d5"];
export function berechneStandardBedarf(standort, fahrten, standard = STANDARD_BEDARF) {
  if (BEDARF_OHNE_PERSONAL.includes(standort)) return 0;
  if (!fahrten.length) return standard;
  const sonderHier = fahrten.some((f) => f.zug === "sonderzug" && (!Array.isArray(f.standorte) || f.standorte.includes(standort)));
  const regel = fahrten.filter((f) => f.zug !== "sonderzug");
  if (standort === "lambrecht") {
    return regel.filter((f) => BEDARF_LAMBRECHT_ZUEGE.includes(f.zug)).length + (sonderHier ? standard : 0);
  }
  return (regel.length || sonderHier) ? standard : 0;
}

// Reine Rechenfunktion (ohne Datenbank, gut prüfbar):
// Gibt je Standort die Zahl fehlender Dienste zurück, in der Reihenfolge Neustadt, Lambrecht, Elmstein.
export function fehlende(bedarfJeStandort, istJeStandort) {
  return Object.keys(STANDORTE).map((st) => {
    const bedarf = Number.isInteger(bedarfJeStandort[st]) ? bedarfJeStandort[st] : STANDARD_BEDARF;
    const fehlt = bedarf - (istJeStandort[st] || 0);
    return fehlt > 0 ? { standort: st, fehlt } : null;
  }).filter(Boolean);
}

async function main() {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) throw new Error("Secret FIREBASE_SERVICE_ACCOUNT fehlt.");
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
  const db = admin.firestore();
  const fcm = admin.messaging();

  // ---------- Empfänger: Geräte aller freigegebenen Nutzer ----------
  async function empfaenger({ nurUid, ohneUid, nurAdmins } = {}) {
    const frei = nurAdmins
      ? new Set((await db.collection("admins").get()).docs.map((d) => d.id))
      : new Set((await db.collection("benutzer").where("freigegeben", "==", true).get()).docs.map((d) => d.id));
    const liste = [];
    (await db.collection("pushTokens").get()).docs.forEach((d) => {
      if (!frei.has(d.id)) return;
      if (nurUid && d.id !== nurUid) return;
      if (ohneUid && d.id === ohneUid) return;
      (d.data().tokens || []).forEach((token) => liste.push({ uid: d.id, token }));
    });
    return liste;
  }

  async function senden(titel, text, filter) {
    const ziele = await empfaenger(filter);
    let gesendet = 0;
    for (let i = 0; i < ziele.length; i += 500) {
      const teil = ziele.slice(i, i + 500);
      const antwort = await fcm.sendEachForMulticast({
        tokens: teil.map((z) => z.token),
        notification: { title: titel, body: text },
        webpush: {
          headers: { Urgency: "high", TTL: "86400" },
          fcmOptions: { link: APP_URL },
          // eindeutiges Tag: jede Nachricht bleibt einzeln stehen und ersetzt keine andere
          notification: { icon: APP_URL + "assets/logo.png", tag: "dp-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8), renotify: true }
        }
      });
      gesendet += antwort.successCount;
      // ungültige Geräte (App gelöscht, Erlaubnis entzogen) aufräumen
      for (let j = 0; j < antwort.responses.length; j++) {
        const r = antwort.responses[j];
        const code = r.error && r.error.code;
        if (!r.success && (code === "messaging/registration-token-not-registered" || code === "messaging/invalid-registration-token")) {
          await db.collection("pushTokens").doc(teil[j].uid).update({ tokens: admin.firestore.FieldValue.arrayRemove(teil[j].token) }).catch(() => {});
        }
      }
    }
    // kurze Pause, damit mehrere Nachrichten hintereinander nicht untergehen
    await new Promise((r) => setTimeout(r, 4000));
    return gesendet;
  }

  // ---------- 1) Warteschlange der Admin-Nachrichten ----------
  const offene = await db.collection("pushAuftraege").where("status", "==", "offen").get();
  for (const d of offene.docs) {
    const a = d.data();
    const anzahl = await senden(String(a.titel || "Dienstplan"), String(a.text || ""));
    await d.ref.update({ status: "gesendet", anzahl, gesendet: admin.firestore.FieldValue.serverTimestamp() });
    console.log(`Admin-Nachricht „${a.titel}“ an ${anzahl} Gerät(e) gesendet.`);
  }

  // ---------- 1b) Neue Registrierungen -> nur an Admins ----------
  const wartend = (await db.collection("benutzer").where("freigegeben", "==", false).get()).docs;
  for (const d of wartend) {
    const markerRef = db.collection("pushLog").doc("neuernutzer_" + d.id);
    if ((await markerRef.get()).exists) continue;
    const x = d.data();
    const anzahl = await senden(
      "Neue Registrierung im Dienstplan",
      `${x.name || x.email || "Jemand"} wartet auf Freigabe. Im Reiter „Admin“ freischalten.`,
      { nurAdmins: true }
    );
    await markerRef.set({ email: x.email || "", anzahl, zeit: admin.firestore.FieldValue.serverTimestamp() });
    console.log(`Neue Registrierung gemeldet (${anzahl} Admin-Gerät(e)): ${x.email}`);
  }

  const heute = berlin();
  const zeitText = (d) => (d.von || d.bis) ? `${d.von || "?"}–${d.bis || "?"} Uhr` : "";

  // ---------- 2) Vertretungssuche (jederzeit) ----------
  const gesucht = (await db.collection("dienste").where("vertretungGesucht", "==", true).get()).docs
    .filter((d) => d.data().fahrtag >= heute.tag);
  const markerSnap = await db.collection("pushLog")
    .where(admin.firestore.FieldPath.documentId(), ">=", "vertretung_")
    .where(admin.firestore.FieldPath.documentId(), "<", "vertretung`").get();
  const markerIds = new Set(markerSnap.docs.map((d) => d.id));
  const gesuchtIds = new Set(gesucht.map((d) => "vertretung_" + d.id));
  for (const d of gesucht) {
    if (markerIds.has("vertretung_" + d.id)) continue;
    const x = d.data();
    const anzahl = await senden(
      `Vertretung gesucht am ${kurzDatum(x.fahrtag)}`,
      `${x.name || "Jemand"} sucht Ersatz für den Dienst in ${STANDORTE[x.standort] || x.standort}${zeitText(x) ? " (" + zeitText(x) + ")" : ""}. In der App „Übernehmen“ tippen.`,
      { ohneUid: x.uid }
    );
    await db.collection("pushLog").doc("vertretung_" + d.id).set({ fahrtag: x.fahrtag, anzahl, zeit: admin.firestore.FieldValue.serverTimestamp() });
    console.log(`Vertretungssuche gemeldet (${anzahl} Gerät(e)): ${x.name} ${x.fahrtag}`);
  }
  // Suche beendet oder Dienst übernommen -> Marker löschen, damit eine neue Suche wieder meldet
  for (const m of markerSnap.docs) if (!gesuchtIds.has(m.id)) await m.ref.delete();

  // ---------- Ab hier nur im Zeitfenster ----------
  if (heute.stunde < ERINNERUNG_AB_UHR || heute.stunde >= ERINNERUNG_BIS_UHR) { console.log("Außerhalb des Erinnerungsfensters."); return; }

  // ---------- 3) Erinnerungen an unbesetzte Dienste (7 und 2 Tage vorher) ----------
  for (const er of ERINNERUNGEN) {
    const ziel = tagPlus(heute.tag, er.tage);
    const logRef = db.collection("pushLog").doc(`${er.key}_${heute.tag}`);
    if ((await logRef.get()).exists) { console.log(`Erinnerung ${er.tage} Tage vorher für heute schon erledigt.`); continue; }
    const fahrten = (await db.collection("fahrten").where("fahrtag", "==", ziel).get()).docs.map((d) => d.data());
    let nachricht = null;
    if (fahrten.length) {
      const bedarf = {}, ist = {};
      for (const st of Object.keys(STANDORTE)) {
        const plan = await db.collection("dienstplan").doc(`${ziel}_${st}`).get();
        if (plan.exists && Number.isInteger(plan.data().bedarf)) bedarf[st] = plan.data().bedarf;
        else bedarf[st] = berechneStandardBedarf(st, fahrten);
        ist[st] = (await db.collection("dienste").where("fahrtag", "==", ziel).where("standort", "==", st).get()).size;
      }
      const luecken = fehlende(bedarf, ist);
      if (luecken.length) {
        const art = fahrten.find((f) => f.fahrtText)?.fahrtText || ART_NAME[fahrten[0].fahrtart] || "Fahrtag";
        nachricht = {
          titel: er.tage <= 2 ? `Dringend: Dienste am ${kurzDatum(ziel)} noch offen` : `Dienste am ${kurzDatum(ziel)} noch offen`,
          text: `${art}: ` + luecken.map((l) => `${STANDORTE[l.standort]} ${l.fehlt} Person${l.fehlt === 1 ? "" : "en"}`).join(", ") + (er.tage <= 2 ? ". Bitte kurzfristig eintragen!" : ". Wer kann?")
        };
      }
    }
    let anzahl = 0;
    if (nachricht) {
      anzahl = await senden(nachricht.titel, nachricht.text);
      console.log(`Erinnerung ${er.tage} Tage vorher gesendet (${anzahl} Gerät(e)): ${nachricht.titel} – ${nachricht.text}`);
    } else {
      console.log(`Für ${ziel} ist nichts zu erinnern (kein Fahrtag oder alles besetzt).`);
    }
    await logRef.set({ zielTag: ziel, gesendet: !!nachricht, anzahl, zeit: admin.firestore.FieldValue.serverTimestamp() });
  }

  // ---------- 4) Persönliche Erinnerungen: 7 Tage vorher und am Vortag ----------
  const PERSOENLICH = [
    { tage: 7, key: "dienst7", titel: "In einer Woche ist dein Dienst" },
    { tage: 1, key: "dienst", titel: "Morgen ist dein Dienst" }
  ];
  for (const pe of PERSOENLICH) {
    const tag = tagPlus(heute.tag, pe.tage);
    const dienste = (await db.collection("dienste").where("fahrtag", "==", tag).get()).docs;
    for (const d of dienste) {
      const x = d.data();
      if (!x.uid) continue;
      const ref = db.collection("pushLog").doc(`${pe.key}_${d.id}_${tag}`);
      if ((await ref.get()).exists) continue;
      const zeit = zeitText(x);
      const anzahl = await senden(
        pe.titel,
        `${kurzDatum(tag)}: Dienst in ${STANDORTE[x.standort] || x.standort}${x.zug ? " (" + x.zug.toUpperCase() + ")" : ""}${zeit ? ", " + zeit : ""}.${x.vertretungGesucht ? " (Vertretung wird gesucht)" : ""}`,
        { nurUid: x.uid }
      );
      await ref.set({ uid: x.uid, anzahl, zeit: admin.firestore.FieldValue.serverTimestamp() });
      console.log(`Persönliche Erinnerung (${pe.tage} Tage) an ${x.name || x.uid} (${anzahl} Gerät(e)).`);
    }
  }
}

// Nur ausführen, wenn direkt gestartet (nicht beim Import in Tests)
if (import.meta.url === `file://${process.argv[1]}`) {
  main().then(() => process.exit(0)).catch((err) => { console.error(err); process.exit(1); });
}

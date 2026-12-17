// Läuft alle paar Minuten in GitHub Actions (siehe .github/workflows/dienst-benachrichtigung.yml).
// 1) Admin-Nachrichten aus der Warteschlange (pushAuftraege) versenden
// 2) Einmal täglich: Fahrtage in genau 7 Tagen prüfen und bei unbesetzten Diensten erinnern
import admin from "firebase-admin";

const ERINNERUNG_TAGE_VORHER = 7;       // wie viele Tage vor dem Fahrtag erinnert wird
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
  async function empfaenger() {
    const frei = new Set((await db.collection("benutzer").where("freigegeben", "==", true).get()).docs.map((d) => d.id));
    const liste = [];
    (await db.collection("pushTokens").get()).docs.forEach((d) => {
      if (!frei.has(d.id)) return;
      (d.data().tokens || []).forEach((token) => liste.push({ uid: d.id, token }));
    });
    return liste;
  }

  async function senden(titel, text) {
    const ziele = await empfaenger();
    let gesendet = 0;
    for (let i = 0; i < ziele.length; i += 500) {
      const teil = ziele.slice(i, i + 500);
      const antwort = await fcm.sendEachForMulticast({
        tokens: teil.map((z) => z.token),
        notification: { title: titel, body: text },
        webpush: { fcmOptions: { link: APP_URL }, notification: { icon: APP_URL + "assets/logo.png" } }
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

  // ---------- 2) Tägliche Erinnerung ----------
  const jetzt = berlin();
  if (jetzt.stunde < ERINNERUNG_AB_UHR || jetzt.stunde >= ERINNERUNG_BIS_UHR) { console.log("Außerhalb des Erinnerungsfensters."); return; }
  const ziel = tagPlus(jetzt.tag, ERINNERUNG_TAGE_VORHER);
  const logRef = db.collection("pushLog").doc(`erinnerung_${jetzt.tag}`);
  if ((await logRef.get()).exists) { console.log("Erinnerung für heute schon erledigt."); return; }

  const fahrten = (await db.collection("fahrten").where("fahrtag", "==", ziel).get()).docs.map((d) => d.data());
  let nachricht = null;
  if (fahrten.length) {
    const bedarf = {}, ist = {};
    for (const st of Object.keys(STANDORTE)) {
      const plan = await db.collection("dienstplan").doc(`${ziel}_${st}`).get();
      if (plan.exists) bedarf[st] = plan.data().bedarf;
      ist[st] = (await db.collection("dienste").where("fahrtag", "==", ziel).where("standort", "==", st).get()).size;
    }
    const luecken = fehlende(bedarf, ist);
    if (luecken.length) {
      const art = fahrten.find((f) => f.fahrtText)?.fahrtText || ART_NAME[fahrten[0].fahrtart] || "Fahrtag";
      nachricht = {
        titel: `Dienste am ${kurzDatum(ziel)} noch offen`,
        text: `${art}: ` + luecken.map((l) => `${STANDORTE[l.standort]} ${l.fehlt} Person${l.fehlt === 1 ? "" : "en"}`).join(", ") + ". Wer kann?"
      };
    }
  }
  let anzahl = 0;
  if (nachricht) {
    anzahl = await senden(nachricht.titel, nachricht.text);
    console.log(`Erinnerung gesendet (${anzahl} Gerät(e)): ${nachricht.titel} – ${nachricht.text}`);
  } else {
    console.log(`Für ${ziel} ist nichts zu erinnern (kein Fahrtag oder alles besetzt).`);
  }
  await logRef.set({ zielTag: ziel, gesendet: !!nachricht, anzahl, zeit: admin.firestore.FieldValue.serverTimestamp() });
}

// Nur ausführen, wenn direkt gestartet (nicht beim Import in Tests)
if (import.meta.url === `file://${process.argv[1]}`) {
  main().then(() => process.exit(0)).catch((err) => { console.error(err); process.exit(1); });
}

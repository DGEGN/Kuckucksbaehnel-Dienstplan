# Dienstplan-App · Einrichtung (einmalig)

Die App läuft auf GitHub Pages, die Push-Nachrichten verschickt ein kleines Skript in
GitHub Actions. Alles nutzt das bestehende Firebase-Projekt von Fahrgastzähler und Kassenapp.

## 1. Neues GitHub-Repository
1. Neues Repository anlegen: **Kuckucksbaehnel-Dienstplan** (öffentlich, sonst reichen die kostenlosen Actions-Minuten nicht).
2. Alle Dateien dieses Ordners hochladen, auch den versteckten Ordner `.github/workflows`
   (am einfachsten „Add file → Upload files“ und den ganzen Ordner per Drag & Drop hineinziehen).
3. Ordner `assets/` mit `logo.png` anlegen (gleiches Logo wie in den anderen Apps).
4. Settings → Pages → Branch `main`, Ordner `/ (root)` → Save.

## 2. Firebase-Konfiguration eintragen
Die Werte sind dieselben wie in der Kassenapp (`app.js` dort, `firebaseConfig`).
Eintragen in **zwei** Dateien: `app.js` und `firebase-messaging-sw.js`.

## 3. Web-Push-Schlüssel (VAPID)
Firebase-Konsole → Projekteinstellungen → **Cloud Messaging** → „Web-Push-Zertifikate“ →
**Schlüsselpaar generieren**. Den langen Schlüssel in `app.js` bei `VAPID_KEY` eintragen.
(Steht dort „Firebase Cloud Messaging API (V1)“ auf „Deaktiviert“, bitte aktivieren.)

## 4. Firestore-Regeln
Den Inhalt von `firestore.rules` in Firebase → Firestore → Regeln einfügen und **veröffentlichen**.
Das ist die komplette Regeldatei (die bisherigen Regeln plus Push). Sie ersetzt die alte.

## 5. Schlüssel für das Versandskript
1. Firebase-Konsole → Projekteinstellungen → **Dienstkonten** → „Neuen privaten Schlüssel generieren“.
   Es lädt sich eine `.json`-Datei herunter. **Niemals** ins Repository hochladen!
2. GitHub-Repo → Settings → Secrets and variables → Actions → **New repository secret**:
   Name `FIREBASE_SERVICE_ACCOUNT`, Wert: den **gesamten Inhalt** der JSON-Datei einfügen.
3. Reiter **Actions** → Workflow „Dienst-Benachrichtigungen“ aktivieren → **Run workflow** (Test).
   Im Protokoll sollte stehen: „Außerhalb des Erinnerungsfensters“ oder „Für … ist nichts zu erinnern“.

## 6. Autorisierte Domain
Firebase → Authentication → Einstellungen → Autorisierte Domains: `dgegn.github.io` ist schon da.

## 7. Testen
1. App öffnen, anmelden, Reiter **Mitteilungen** → „Benachrichtigungen einschalten“ → erlauben.
2. Als Admin im Reiter **Admin** eine Testnachricht senden. Sie kommt innerhalb weniger Minuten an.
3. iPhone: App vorher zum Home-Bildschirm hinzufügen und von dort öffnen.

## So funktioniert die Erinnerung
- Das Skript läuft alle 5 Minuten. Zwischen 8 und 20 Uhr prüft es **einmal täglich**, ob in genau 7 Tagen
  ein Fahrtag ist und ob dort in einem Standort weniger Personen eingeplant sind als der Bedarf
  (Standard 2, im Kalender je Tag änderbar).
- Gibt es Lücken, bekommen alle freigegebenen Nutzer mit aktivierten Benachrichtigungen eine Nachricht,
  z. B. „Sa 26.12. Nikolausfahrt: Neustadt 1 Person, Elmstein 2 Personen. Wer kann?“.
- Admin-Nachrichten aus der App werden von demselben Skript verschickt (Verzögerung je nach GitHub bis ca. 10 Minuten).

## Gut zu wissen
- GitHub schaltet geplante Workflows in öffentlichen Repos nach 60 Tagen ohne Aktivität ab.
  Taucht im Reiter Actions ein Hinweis dazu auf: einfach wieder aktivieren (oder eine kleine Änderung einchecken).
- Fahrtage wie Sonderfahrten kann man jetzt mit **Freitext** beschriften, er erscheint im Kalender.
  Dafür bekommt jede Fahrt das Feld `fahrtText`; die Fahrgastzählapp ignoriert es.

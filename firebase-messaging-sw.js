// Service Worker für Push-Benachrichtigungen (Firebase Cloud Messaging).
// Nachrichten mit "notification"-Inhalt zeigt der Browser im Hintergrund selbst an;
// ein Tipp darauf öffnet die in der Nachricht hinterlegte App-Adresse.
importScripts("https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js");

// TODO: dieselbe Konfiguration wie in app.js
firebase.initializeApp({
  apiKey: "AIzaSyCpfHTMh8zx2hmcxjF-ayIjW0lFtJcBtSM",
  authDomain: "kuckuck-fahrkarten.firebaseapp.com",
  databaseURL: "https://kuckuck-fahrkarten-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "kuckuck-fahrkarten",
  storageBucket: "kuckuck-fahrkarten.firebasestorage.app",
  messagingSenderId: "732559401683",
  appId: "1:732559401683:web:dbfb8ef56c85c73de46a26"
});

firebase.messaging();
// Nötig, damit Chrome die Seite als installierbare App anbietet (tut sonst nichts).
self.addEventListener("fetch", () => {});

// Service Worker für Push-Benachrichtigungen (Firebase Cloud Messaging).
// Nachrichten mit "notification"-Inhalt zeigt der Browser im Hintergrund selbst an;
// ein Tipp darauf öffnet die in der Nachricht hinterlegte App-Adresse.
importScripts("https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js");

// TODO: dieselbe Konfiguration wie in app.js
firebase.initializeApp({
  apiKey: "DEIN_API_KEY",
  authDomain: "DEIN_PROJEKT.firebaseapp.com",
  projectId: "DEIN_PROJEKT",
  storageBucket: "DEIN_PROJEKT.appspot.com",
  messagingSenderId: "DEINE_SENDER_ID",
  appId: "DEINE_APP_ID"
});

firebase.messaging();

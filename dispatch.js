// Sofortversand: Sobald ein Admin eine Nachricht in die Warteschlange legt, wird der GitHub-Workflow
// sofort gestartet (statt auf den nächsten geplanten Lauf zu warten).
// Das Zugriffs-Token liegt nicht im Code, sondern in Firestore (geheim/github), lesbar nur für Admins.
import { getApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, doc, getDoc, collection, query, where, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const REPO = "dgegn/Kuckucksbaehnel-Dienstplan";
const WORKFLOW = "dienst-benachrichtigung.yml";
const BRANCH = "main";

const app = getApp();
const db = getFirestore(app);
const auth = getAuth(app);
let stop = null;
let bekannt = new Set();
let erstesMal = true;

function meldung(text) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = text;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 4500);
}

async function workflowStarten() {
  let token = "";
  try { token = (await getDoc(doc(db, "geheim", "github"))).data()?.token || ""; } catch (e) { /* kein Token / kein Admin */ }
  if (!token) { console.warn("Sofortversand: Kein Token hinterlegt (geheim/github)."); return; }
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
      method: "POST",
      headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
      body: JSON.stringify({ ref: BRANCH })
    });
    if (r.status === 204) meldung("Versand gestartet – die Nachricht kommt in ca. 1 Minute.");
    else meldung("Sofortversand nicht möglich (GitHub: " + r.status + "). Die Nachricht geht beim nächsten geplanten Lauf raus.");
  } catch (e) {
    meldung("Sofortversand nicht möglich. Die Nachricht geht beim nächsten geplanten Lauf raus.");
  }
}

onAuthStateChanged(auth, async (user) => {
  if (stop) { stop(); stop = null; }
  bekannt = new Set(); erstesMal = true;
  if (!user) return;
  let admin = false;
  try { admin = (await getDoc(doc(db, "admins", user.uid))).exists(); } catch (e) { /* kein Admin */ }
  if (!admin) return;
  stop = onSnapshot(query(collection(db, "pushAuftraege"), where("status", "==", "offen")), (snap) => {
    let neuVonMir = false;
    snap.docChanges().forEach((c) => {
      if (c.type === "added" && !bekannt.has(c.doc.id)) {
        bekannt.add(c.doc.id);
        // nur auslösen, wenn DIESES Gerät die Nachricht gerade angelegt hat
        if (!erstesMal && c.doc.metadata.hasPendingWrites) neuVonMir = true;
      }
    });
    erstesMal = false;
    if (neuVonMir) workflowStarten();
  }, () => {});
});

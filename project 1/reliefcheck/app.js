import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, GoogleAuthProvider, signInWithPopup, signOut, sendPasswordResetEmail, updateProfile } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, collection, addDoc, onSnapshot, query, orderBy, limit, serverTimestamp, updateDoc, doc } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { analyze } from "./analysis.js";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const toast = m => { const t = $("toast"); t.textContent = m; t.classList.add("show"); setTimeout(() => t.classList.remove("show"), 2600); };

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
let user = null, reports = [], unsub = null, mode = "signin";

/* ---------- Auth ---------- */
const friendly = e => ({
  "auth/invalid-credential":"Email or password is incorrect.",
  "auth/email-already-in-use":"An account with this email already exists. Sign in instead.",
  "auth/weak-password":"Use a password with at least 6 characters.",
  "auth/invalid-email":"Enter a valid email address.",
  "auth/popup-closed-by-user":"The Google window was closed before sign-in finished.",
  "auth/network-request-failed":"No connection. Check your internet and try again.",
  "auth/configuration-not-found":"Enable Authentication in the Firebase console first.",
  "auth/api-key-not-valid.-please-pass-a-valid-api-key.":"Firebase config is missing. Edit firebase-config.js."
}[e.code] || e.message);

function setMode(m){
  mode = m;
  const up = m === "signup";
  $("authTitle").textContent = up ? "Create account" : "Sign in";
  $("authSub").textContent = up ? "Create an account to submit and review reports." : "Use your account to submit and review reports.";
  $("authSubmit").textContent = up ? "Create account" : "Sign in";
  $("toggleMode").textContent = up ? "I already have an account" : "Create an account";
  $("nameWrap").hidden = !up;
  $("password").autocomplete = up ? "new-password" : "current-password";
  $("authError").textContent = "";
}
$("toggleMode").onclick = () => setMode(mode === "signin" ? "signup" : "signin");

$("authForm").onsubmit = async e => {
  e.preventDefault();
  const email = $("email").value.trim(), pw = $("password").value;
  if(!email || pw.length < 6) { $("authError").textContent = "Enter your email and a password of at least 6 characters."; return; }
  $("authSubmit").disabled = true; $("authError").textContent = "";
  try{
    if(mode === "signup"){
      const c = await createUserWithEmailAndPassword(auth, email, pw);
      if($("name").value.trim()) await updateProfile(c.user, { displayName: $("name").value.trim() });
    } else await signInWithEmailAndPassword(auth, email, pw);
  }catch(err){ $("authError").textContent = friendly(err); }
  $("authSubmit").disabled = false;
};
$("googleBtn").onclick = async () => { try{ await signInWithPopup(auth, new GoogleAuthProvider()); }catch(err){ $("authError").textContent = friendly(err); } };
$("resetBtn").onclick = async () => {
  const email = $("email").value.trim();
  if(!email){ $("authError").textContent = "Enter your email above, then select Forgot password."; return; }
  try{ await sendPasswordResetEmail(auth, email); toast("Password reset email sent"); }catch(err){ $("authError").textContent = friendly(err); }
};
$("signOut").onclick = () => signOut(auth);

onAuthStateChanged(auth, u => {
  user = u;
  $("auth").hidden = !!u; $("app").hidden = !u;
  if(unsub){ unsub(); unsub = null; }
  if(u){
    $("userName").textContent = u.displayName || u.email;
    unsub = onSnapshot(query(collection(db, "reports"), orderBy("createdAt","desc"), limit(200)),
      snap => { reports = snap.docs.map(d => ({ id: d.id, ...d.data() })); render(); },
      err => toast(err.code === "permission-denied" ? "Permission denied. Publish firestore.rules." : err.message));
  } else reports = [];
});

/* ---------- Submit ---------- */
$("reportForm").onsubmit = async e => {
  e.preventDefault();
  $("formError").textContent = "";
  const r = { title: $("title").value.trim(), text: $("text").value.trim(), type: $("type").value, location: $("location").value.trim(), source: $("source").value.trim() };
  if(!r.title || r.text.length < 20){ $("formError").textContent = "Add a headline and at least 20 characters of detail."; return; }
  const a = analyze(r, reports);
  $("submitBtn").disabled = true;
  try{
    await addDoc(collection(db, "reports"), {
      ...r, score: a.score, label: a.label, confidence: a.confidence,
      signals: a.signals, duplicateOf: a.duplicate?.id || null, duplicateTitle: a.duplicate?.title || null,
      votes: {}, authorId: user.uid, authorName: user.displayName || user.email, createdAt: serverTimestamp()
    });
    showResult(a);
    e.target.reset();
    toast("Report submitted");
  }catch(err){ $("formError").textContent = err.code === "permission-denied" ? "Permission denied. Publish firestore.rules in Firebase." : err.message; }
  $("submitBtn").disabled = false;
};

function showResult(a){
  const cls = a.label === "Likely reliable" ? "ok" : a.label === "Likely misleading" ? "bad" : "";
  const bar = cls === "ok" ? "" : cls === "bad" ? "bad" : "mid";
  $("result").hidden = false;
  $("result").innerHTML = `
    <div class="card-head"><h3>${a.score}/100</h3><span class="chip ${cls}">${a.label}</span></div>
    <div class="meter"><i class="${bar}" style="width:${a.score}%"></i></div>
    <small class="muted">Confidence in this estimate: ${a.confidence}</small>
    ${a.duplicate ? `<div class="note">Looks like a duplicate of “${esc(a.duplicate.title)}” (${Math.round(a.duplicate.sim*100)}% similar). It was linked to the original.</div>` : ""}
    <ul>${a.signals.map(s => `<li class="${s.pts < 0 ? "neg" : ""}">${esc(s.msg)}</li>`).join("")}</ul>
    <div class="note">${a.caution}</div>`;
}

/* ---------- Votes ---------- */
async function vote(id, value){
  const r = reports.find(x => x.id === id);
  const next = r.votes?.[user.uid] === value ? null : value;
  try{ await updateDoc(doc(db, "reports", id), { [`votes.${user.uid}`]: next }); }
  catch(err){ toast(err.message); }
}
$("list").onclick = e => { const b = e.target.closest("[data-vote]"); if(b) vote(b.dataset.id, b.dataset.vote); };

/* ---------- Render ---------- */
["search","fStatus","fType"].forEach(id => $(id).addEventListener("input", render));

function render(){
  const dup = reports.filter(r => r.duplicateOf).length;
  const cnt = l => reports.filter(r => r.label === l).length;
  $("stats").innerHTML = [["Reports", reports.length],["Likely reliable", cnt("Likely reliable")],["Unconfirmed", cnt("Unconfirmed")],["Duplicates flagged", dup]]
    .map(([k,v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join("");

  const q = $("search").value.toLowerCase(), fs = $("fStatus").value, ft = $("fType").value;
  const rows = reports.filter(r => (!fs || r.label === fs) && (!ft || r.type === ft) && (!q || `${r.title} ${r.text} ${r.location}`.toLowerCase().includes(q)));
  if(!rows.length){ $("list").innerHTML = `<div class="empty">${reports.length ? "No reports match these filters." : "No reports yet. Submit the first one using the form."}</div>`; return; }

  $("list").innerHTML = rows.map(r => {
    const cls = r.label === "Likely reliable" ? "ok" : r.label === "Likely misleading" ? "bad" : "";
    const bar = cls === "ok" ? "" : cls === "bad" ? "bad" : "mid";
    const v = Object.values(r.votes || {});
    const mine = r.votes?.[user.uid];
    const when = r.createdAt?.toDate ? r.createdAt.toDate().toLocaleString([], { dateStyle:"medium", timeStyle:"short" }) : "just now";
    let host = ""; try{ host = r.source ? new URL(r.source).hostname : ""; }catch{}
    return `<article class="card ${cls}">
      <div class="card-head"><h3>${esc(r.title)}</h3><span class="chip ${cls}">${esc(r.label)}</span></div>
      <div class="meter"><i class="${bar}" style="width:${r.score}%"></i></div>
      <p>${esc(r.text.length > 260 ? r.text.slice(0,260) + "…" : r.text)}</p>
      <div class="meta"><span>${esc(r.type)}</span>${r.location ? `<span>${esc(r.location)}</span>` : ""}<span>Score ${r.score} (${esc(r.confidence)} confidence)</span><span>${when}</span><span>by ${esc(r.authorName)}</span>${host ? `<a href="${esc(r.source)}" target="_blank" rel="noopener noreferrer">${esc(host)}</a>` : "<span>No source</span>"}</div>
      ${r.duplicateOf ? `<div class="note">Possible duplicate of “${esc(r.duplicateTitle || "an earlier report")}”</div>` : ""}
      <div class="actions">
        <button class="vote ${mine==="confirm"?"on":""}" data-id="${r.id}" data-vote="confirm">Confirm ${v.filter(x=>x==="confirm").length}</button>
        <button class="vote ${mine==="dispute"?"on":""}" data-id="${r.id}" data-vote="dispute">Dispute ${v.filter(x=>x==="dispute").length}</button>
      </div></article>`;
  }).join("");
}

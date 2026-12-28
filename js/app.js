import { initializeApp } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, sendPasswordResetEmail, signOut }
  from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
import { getFirestore, doc, getDoc } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { $, esc } from "./ui.js";

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export let session = null; // { uid, email, name, isAdmin }

const trainee = [["services","My Services"],["tutorials","Tutorials"],["profile","Profile"]];
const admin = [["dashboard","Dashboard"],["services","My Services"],["manage","Manage Services"],["trainees","Manage Trainees"],["tutorials","Tutorials"]];
const form = $("#loginForm");
const say = t => $("#loginMsg").textContent = t;

document.documentElement.dataset.theme = localStorage.theme ||
  (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
$("#themeBtn").onclick = () => {
  const r = document.documentElement;
  localStorage.theme = r.dataset.theme = r.dataset.theme === "dark" ? "light" : "dark";
};
$("#menuBtn").onclick = e => { e.stopPropagation(); $("#sidebar").classList.add("open"); };
document.addEventListener("click", e => {
  if (!e.target.closest("#sidebar") || e.target.closest("a")) $("#sidebar").classList.remove("open");
});
$("#logoutBtn").onclick = () => signOut(auth);

form.onsubmit = async e => {
  e.preventDefault();
  say("");
  try { await signInWithEmailAndPassword(auth, form.email.value.trim(), form.password.value); }
  catch { say("Could not log in. Check your email, password and internet."); }
};
$("#resetBtn").onclick = async () => {
  if (!form.email.value) return say("Type your email first, then press Reset password.");
  try {
    await sendPasswordResetEmail(auth, form.email.value.trim());
    say("If this account exists, a reset link has been sent. Check spam too.");
  } catch { say("Could not send the reset email. Check the address."); }
};

function show(screen) {
  $("#loader").hidden = true;
  $("#login").hidden = screen !== "login";
  $("#app").hidden = screen !== "app";
}

onAuthStateChanged(auth, async user => {
  session = null;
  $("#view").innerHTML = "";
  if (!user) return show("login");
  $("#loader").hidden = false;
  try {
    const isAdmin = (await getDoc(doc(db, "admins", user.uid))).exists();
    let name = "Admin";
    if (!isAdmin) {
      const p = await getDoc(doc(db, "trainees", user.uid));
      if (!p.exists() || !p.data().active) throw new Error("blocked");
      name = p.data().name;
    }
    session = { uid: user.uid, email: user.email, name, isAdmin };
    $("#nav").innerHTML = (isAdmin ? admin : trainee)
      .map(([id, label]) => `<a href="#${id}">${label}</a>`).join("");
    form.reset();
    show("app");
    route();
  } catch (err) {
    say(err.message === "blocked" ? "Your account is disabled or removed. Contact your admin."
                                  : "Could not load your account. Try again.");
    await signOut(auth);
    show("login");
  }
});

async function route() {
  if (!session) return;
  const pages = (session.isAdmin ? admin : trainee).map(p => p[0]);
  const id = pages.includes(location.hash.slice(1)) ? location.hash.slice(1) : pages[0];
  document.querySelectorAll("#nav a").forEach(a => a.classList.toggle("active", a.hash === "#" + id));
  const view = document.createElement("div");
  view.innerHTML = `<p class="muted">Loading…</p>`;
  $("#view").replaceChildren(view);
  try {
    if (id === "profile") {
      view.innerHTML = `<h1>Profile</h1><div class="card"><p>${esc(session.name)}</p><p>${esc(session.email)}</p></div>`;
    } else if (id === "tutorials") {
      (await import("./tutorials.js")).render(view);
    } else if (id === "trainees" || id === "dashboard") {
      const m = await import("./trainees.js");
      (id === "trainees" ? m.render : m.dashboard)(view);
    } else {
      const m = await import("./services.js");
      (id === "manage" ? m.manage : m.render)(view);
    }
  } catch {
    view.innerHTML = `<p class="msg">This page could not load. Refresh and try again.</p>`;
  }
}
addEventListener("hashchange", route);

import { initializeApp } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js";
import { initializeAuth, inMemoryPersistence, createUserWithEmailAndPassword, deleteUser, signOut }
  from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
import { collection, getDocs, doc, setDoc, updateDoc, deleteDoc }
  from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";
import { db } from "./app.js";
import { firebaseConfig } from "./firebase-config.js";
import { $, esc, toast, formModal, confirmDelete } from "./ui.js";

// Second app, so creating a trainee does not log the admin out
const helper = initializeAuth(initializeApp(firebaseConfig, "helper"), { persistence: inMemoryPersistence });
const all = async name => (await getDocs(collection(db, name))).docs.map(d => ({ id: d.id, ...d.data() }));

export async function dashboard(view) {
  const [t, s, v] = await Promise.all(["trainees", "services", "tutorials"].map(all));
  view.innerHTML = `<h1>Dashboard</h1><div class="grid" style="--cols:2">${[
    ["Trainees", t.length, "trainees"], ["Active trainees", t.filter(x => x.active).length, "trainees"],
    ["Services", s.length, "manage"], ["Tutorials", v.length, "tutorials"]]
    .map(([label, n, page]) => `<a class="card tile" href="#${page}"><h1>${n}</h1>${label}</a>`).join("")}</div>`;
}

async function create({ name, email, password }) {
  let user;
  try {
    ({ user } = await createUserWithEmailAndPassword(helper, email, password));
  } catch (e) {
    throw new Error(e.code === "auth/email-already-in-use"
      ? "This email already has a login. Delete it in Firebase console > Authentication, then try again."
      : "Could not create the account. Check the email and use a password of 6 or more characters.");
  }
  try { await setDoc(doc(db, "trainees", user.uid), { name, email, active: true }); }
  catch (e) { await deleteUser(user); throw e; }
  finally { await signOut(helper); }
}

export async function render(view) {
  const list = (await all("trainees")).sort((a, b) => a.name.localeCompare(b.name));
  view.innerHTML = `<h1>Manage Trainees</h1><div class="toolbar">
    <input type="search" id="q" placeholder="Search name or email" aria-label="Search trainees">
    <button class="btn" id="add">Add trainee</button></div><div id="rows"></div>`;
  const rows = $("#rows", view);
  const draw = () => {
    const q = $("#q", view).value.toLowerCase();
    rows.innerHTML = list.filter(t => (t.name + t.email).toLowerCase().includes(q)).map(t => `
      <div class="card row" data-id="${t.id}"><span class="grow">${esc(t.name)}${t.active ? "" : " (disabled)"}<br>
      <small class="muted">${esc(t.email)}</small></span><button class="btn ghost" data-act="edit">Edit</button>
      <button class="btn ghost" data-act="toggle">${t.active ? "Disable" : "Enable"}</button>
      <button class="btn danger" data-act="del">Delete</button></div>`).join("") || `<p class="muted">No trainees found.</p>`;
  };
  $("#q", view).oninput = draw;
  $("#add", view).onclick = () => formModal("Add trainee", `
    <label>Name <input name="fullName" required></label>
    <label>Email <input name="email" type="email" autocomplete="off" required></label>
    <label>Password <input name="password" type="password" autocomplete="new-password" minlength="6" required></label>`,
    async f => {
      await create({ name: f.fullName.value.trim(), email: f.email.value.trim(), password: f.password.value });
      toast("Trainee created");
      render(view);
    });
  rows.onclick = async e => {
    const act = e.target.dataset.act;
    if (!act) return;
    const t = list.find(x => x.id === e.target.closest("[data-id]").dataset.id);
    const ref = doc(db, "trainees", t.id);
    if (act === "toggle") {
      try { await updateDoc(ref, { active: !t.active }); render(view); }
      catch { toast("Could not update. Try again."); }
    } else if (act === "edit") {
      formModal("Edit trainee", `<label>Name <input name="fullName" required value="${esc(t.name)}"></label>`,
        async f => { await updateDoc(ref, { name: f.fullName.value.trim() }); render(view); });
    } else {
      confirmDelete(t.name, async () => {
        await deleteDoc(ref);
        toast(`Deleted. Now remove ${t.email} in Firebase console > Authentication.`);
        render(view);
      });
    }
  };
  draw();
}

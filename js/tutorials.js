import { collection, getDocs, doc, addDoc, updateDoc, deleteDoc }
  from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";
import { db, session } from "./app.js";
import { $, esc, toast, formModal, confirmDelete } from "./ui.js";

function youtubeId(link) {
  try {
    const u = new URL(link), host = u.hostname.replace(/^(www|m)\./, "");
    let id = "";
    if (host === "youtu.be") id = u.pathname.split("/")[1];
    else if (host === "youtube.com") id = u.searchParams.get("v") || u.pathname.match(/^\/(shorts|embed|live)\/([\w-]+)/)?.[2];
    return /^[\w-]{11}$/.test(id) ? id : null;
  } catch { return null; }
}
const isMp4 = s => /\.mp4(\?.*)?$/i.test(s);

function player(t) {
  const id = youtubeId(t.source);
  if (id) return `<iframe src="https://www.youtube.com/embed/${id}" title="${esc(t.title)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
  return `<video src="${esc(t.source)}" controls preload="metadata" playsinline></video>`;
}

export async function render(view) {
  const items = (await getDocs(collection(db, "tutorials"))).docs
    .map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.serial - b.serial);
  const admin = session.isAdmin;
  view.innerHTML = `<h1>Tutorials</h1>
    ${admin ? `<div class="toolbar"><button class="btn" id="add">Add tutorial</button></div>` : ""}
    <div class="videos">${items.map(t => `<article class="card" data-id="${t.id}">${player(t)}
      <h3>${t.serial}. ${esc(t.title)}</h3><p>${esc(t.description)}</p>
      ${admin ? `<button class="btn ghost" data-edit>Edit</button> <button class="btn danger" data-del>Delete</button>` : ""}</article>`).join("")}</div>
    ${items.length ? "" : `<p class="muted">No tutorials yet.</p>`}`;
  if (!admin) return;

  const edit = (t = {}) => formModal(t.id ? "Edit tutorial" : "Add tutorial", `
    <label>Serial number <input name="serial" type="number" min="1" required value="${t.serial ?? items.reduce((m, i) => Math.max(m, i.serial), 0) + 1}"></label>
    <label>Title <input name="heading" required value="${esc(t.title)}"></label>
    <label>Description <textarea name="description">${esc(t.description)}</textarea></label>
    <label>YouTube link or MP4 path <input name="source" required placeholder="videos/lesson1.mp4" value="${esc(t.source)}"></label>`,
  async f => {
    const data = { serial: +f.serial.value, title: f.heading.value.trim(),
      description: f.description.value.trim(), source: f.source.value.trim() };
    if (!youtubeId(data.source) && !isMp4(data.source)) throw new Error("Enter a YouTube link or a file ending in .mp4");
    if (items.some(i => i.serial === data.serial && i.id !== t.id) && f.dataset.warned !== f.serial.value) {
      f.dataset.warned = f.serial.value;
      throw new Error("This serial number is already used. Press Save again to keep it.");
    }
    await (t.id ? updateDoc(doc(db, "tutorials", t.id), data) : addDoc(collection(db, "tutorials"), data));
    toast("Saved");
    render(view);
  });
  $("#add", view).onclick = () => edit();
  view.querySelectorAll("[data-id]").forEach(card => {
    const t = items.find(i => i.id === card.dataset.id);
    $("[data-edit]", card).onclick = () => edit(t);
    $("[data-del]", card).onclick = () => confirmDelete(t.title, async () => {
      await deleteDoc(doc(db, "tutorials", t.id));
      render(view);
    });
  });
}

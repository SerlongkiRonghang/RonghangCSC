import { collection, getDocs, doc, addDoc, updateDoc, deleteDoc }
  from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";
import { db, session } from "./app.js";
import { $, esc, toast, formModal, confirmDelete } from "./ui.js";

const load = async () => (await getDocs(collection(db, "services"))).docs
  .map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.serial - b.serial);
const image = s => s.icon ? `<img src="${esc(s.icon)}" alt="">` : `<span style="font-size:2rem">🔗</span>`;

export async function render(view) {
  const items = await load();
  const key = "prefs_" + session.uid;
  let p = { list: false, size: 64, cols: 4 };
  try { Object.assign(p, JSON.parse(localStorage.getItem(key))); } catch {}
  const cats = [...new Set(items.map(s => s.category).filter(Boolean))];
  view.innerHTML = `<h1>My Services</h1>
    <div class="toolbar">
      <input type="search" id="q" placeholder="Search services" aria-label="Search services">
      <select id="cat" aria-label="Category"><option value="">All categories</option>${cats.map(c => `<option>${esc(c)}</option>`).join("")}</select>
      <button class="btn ghost" id="mode"></button>
      <label>Icon size <input type="range" id="size" min="32" max="128" value="${p.size}"></label>
      <label>Columns <input type="range" id="cols" min="2" max="8" value="${p.cols}"></label>
    </div><div id="items"></div>`;
  const box = $("#items", view);
  const draw = () => {
    const q = $("#q", view).value.toLowerCase(), c = $("#cat", view).value;
    const found = items.filter(s => s.name.toLowerCase().includes(q) && (!c || s.category === c));
    box.className = "grid" + (p.list ? " list" : "");
    box.style.setProperty("--icon", p.size + "px");
    box.style.setProperty("--cols", p.cols);
    $("#mode", view).textContent = p.list ? "Show grid" : "Show list";
    box.innerHTML = found.map(s => `<a class="card tile" href="${esc(s.url)}" target="_blank" rel="noopener">${image(s)}<span>${esc(s.name)}</span></a>`).join("")
      || `<p class="muted">No services found.</p>`;
  };
  const save = () => { try { localStorage.setItem(key, JSON.stringify(p)); } catch {} draw(); };
  $("#q", view).oninput = $("#cat", view).onchange = draw;
  $("#mode", view).onclick = () => { p.list = !p.list; save(); };
  $("#size", view).oninput = e => { p.size = +e.target.value; save(); };
  $("#cols", view).oninput = e => { p.cols = +e.target.value; save(); };
  draw();
}

async function shrink(file) {
  let img;
  try { img = await createImageBitmap(file); }
  catch {
    img = new Image();
    img.src = URL.createObjectURL(file);
    await img.decode().catch(() => { throw new Error("This image type cannot be read. Use PNG or JPG."); });
  }
  const c = document.createElement("canvas"), x = c.getContext("2d");
  const w = img.width || 128, h = img.height || 128;
  for (let size = 128; size >= 32; size -= 16) {
    c.width = c.height = 128;
    const k = size / Math.max(w, h);
    x.drawImage(img, (128 - w * k) / 2, (128 - h * k) / 2, w * k, h * k);
    for (const [type, q] of [["image/png"], ["image/webp", .8], ["image/webp", .5]]) {
      const out = c.toDataURL(type, q);
      if (out.length < 66000) return out;
    }
  }
  throw new Error("Could not compress this image. Try a simpler one.");
}

export async function manage(view) {
  const items = await load();
  view.innerHTML = `<h1>Manage Services</h1><div class="toolbar"><button class="btn" id="add">Add service</button></div>
    ${items.map(s => `<div class="card row" data-id="${s.id}"><b>${s.serial}</b>${image(s)}
      <span class="grow">${esc(s.name)}<br><small class="muted">${esc(s.category)} ${esc(s.url)}</small></span>
      <button class="btn ghost" data-edit>Edit</button><button class="btn danger" data-del>Delete</button></div>`).join("")
    || `<p class="muted">Add your first service.</p>`}`;

  const edit = (s = {}) => {
    let icon = s.icon || "", busy = Promise.resolve();
    const next = items.reduce((m, i) => Math.max(m, i.serial), 0) + 1;
    formModal(s.id ? "Edit service" : "Add service", `
      <label>Serial number <input name="serial" type="number" min="1" required value="${s.serial ?? next}"></label>
      <label>Name <input name="name" required value="${esc(s.name)}"></label>
      <label>URL <input name="url" type="url" required placeholder="https://" value="${esc(s.url)}"></label>
      <label>Category <input name="category" value="${esc(s.category)}"></label>
      <label>Icon <input name="file" type="file" accept="image/*"></label>
      <p><img id="preview" width="64" alt="Icon preview" src="${esc(icon)}" ${icon ? "" : "hidden"}></p>`,
    async f => {
      await busy;
      const data = { serial: +f.serial.value, name: f.elements.name.value.trim(), url: f.url.value.trim(),
        category: f.category.value.trim(), icon };
      if (!/^https?:\/\//.test(data.url)) throw new Error("URL must start with http:// or https://");
      const twin = items.find(i => i.serial === data.serial && i.id !== s.id);
      if (twin && f.dataset.warned !== f.serial.value) {
        f.dataset.warned = f.serial.value;
        throw new Error(`Serial ${data.serial} is already used by ${twin.name}. Press Save again to keep it.`);
      }
      await (s.id ? updateDoc(doc(db, "services", s.id), data) : addDoc(collection(db, "services"), data));
      toast("Saved");
      manage(view);
    });
    $("#dialog [name=file]").onchange = e => {
      const file = e.target.files[0];
      if (!file) return;
      busy = shrink(file).then(out => {
        icon = out;
        const pv = $("#preview"); pv.src = out; pv.hidden = false;
      }).catch(err => toast(err.message));
    };
  };
  $("#add", view).onclick = () => edit();
  view.querySelectorAll("[data-id]").forEach(row => {
    const s = items.find(i => i.id === row.dataset.id);
    $("[data-edit]", row).onclick = () => edit(s);
    $("[data-del]", row).onclick = () => confirmDelete(s.name, async () => {
      await deleteDoc(doc(db, "services", s.id));
      manage(view);
    });
  });
}

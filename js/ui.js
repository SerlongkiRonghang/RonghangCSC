export const $ = (s, el = document) => el.querySelector(s);
export const esc = (v = "") => String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export function toast(text) {
  const t = $("#toast");
  t.textContent = text;
  t.classList.add("show");
  clearTimeout(t.timer);
  t.timer = setTimeout(() => t.classList.remove("show"), 3500);
}

// Popup form. onSave gets the form; throw an Error to keep it open and show the message.
export function formModal(title, body, onSave, okText = "Save") {
  const d = $("#dialog");
  d.innerHTML = `<form><h2>${esc(title)}</h2>${body}<p class="msg" role="alert"></p>
    <button class="btn">${esc(okText)}</button>
    <button type="button" class="btn ghost" data-close>Cancel</button></form>`;
  const form = $("form", d);
  $("[data-close]", d).onclick = () => d.close();
  form.onsubmit = async e => {
    e.preventDefault();
    const ok = $("button", form);
    ok.disabled = true;
    try { await onSave(form); d.close(); }
    catch (err) { $(".msg", form).textContent = err.message; }
    ok.disabled = false;
  };
  d.showModal();
}

export function confirmDelete(name, action) {
  formModal("Confirm delete", `<p>Delete “${esc(name)}”? This cannot be undone.</p>`, action, "Delete");
}

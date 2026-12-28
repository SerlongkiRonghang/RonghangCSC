import { auth, db, secondaryAuth } from "./firebase-config.js";
import {
  onAuthStateChanged,
  signOut,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/11.2.0/firebase-auth.js";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.2.0/firebase-firestore.js";

// State
let currentUser = null;
let currentRole = null; // "admin" | "trainee"
let currentProfile = null;

let servicesList = [];
let traineesList = [];
let tutorialsList = [];

let userPrefs = {
  viewMode: "grid",
  iconSize: "md",
  gridCols: "auto"
};

let pendingIconBase64 = null; // null = unchanged on edit, "" = cleared, "data:image/..." = new
let pendingDeleteAction = null;
let unsubscribers = [];

// DOM References
const appLoader = document.getElementById("appLoader");
const loaderText = document.getElementById("loaderText");
const appShell = document.getElementById("appShell");
const sidebar = document.getElementById("sidebar");
const sidebarBackdrop = document.getElementById("sidebarBackdrop");
const sidebarNav = document.getElementById("sidebarNav");
const pageTitle = document.getElementById("pageTitle");
const globalToast = document.getElementById("globalToast");

// Toast
let toastTimer = null;
function showToast(message, isError = false) {
  globalToast.textContent = message;
  globalToast.className = isError ? "toast toast-error" : "toast";
  globalToast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => globalToast.classList.add("hidden"), 3800);
}

// Escape HTML
function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Theme
function initTheme() {
  const toggle = document.getElementById("themeToggleApp");
  toggle?.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    const next = current === "light" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("portal_theme", next);
  });
}

// Mobile Sidebar
function openSidebar() {
  sidebar.classList.add("open");
  sidebarBackdrop.classList.remove("hidden");
}
function closeSidebar() {
  sidebar.classList.remove("open");
  sidebarBackdrop.classList.add("hidden");
}
document.getElementById("openSidebarBtn")?.addEventListener("click", openSidebar);
document.getElementById("closeSidebarBtn")?.addEventListener("click", closeSidebar);
sidebarBackdrop?.addEventListener("click", closeSidebar);

// Logout
document.getElementById("logoutBtn")?.addEventListener("click", async () => {
  cleanupListeners();
  await signOut(auth);
  window.location.replace("./index.html");
});

function cleanupListeners() {
  unsubscribers.forEach((unsub) => {
    try { unsub(); } catch {}
  });
  unsubscribers = [];
}

// Navigation
const NAV_CONFIG = {
  admin: [
    { id: "dashboard", label: "Dashboard", icon: "📊", title: "Admin Dashboard" },
    { id: "my-services", label: "My Services", icon: "🔗", title: "My Services" },
    { id: "manage-services", label: "Manage Services", icon: "⚙️", title: "Manage Services" },
    { id: "manage-trainees", label: "Manage Trainees", icon: "👥", title: "Manage Trainees" },
    { id: "tutorials", label: "Tutorials", icon: "🎬", title: "Video Tutorials" }
  ],
  trainee: [
    { id: "my-services", label: "My Services", icon: "🔗", title: "My Services" },
    { id: "tutorials", label: "Tutorials", icon: "🎬", title: "Video Tutorials" },
    { id: "profile", label: "Profile", icon: "👤", title: "My Profile" }
  ]
};

function buildSidebar() {
  const items = NAV_CONFIG[currentRole] || NAV_CONFIG.trainee;
  sidebarNav.innerHTML = items
    .map(
      (item) => `
      <button type="button" class="nav-item" data-nav="${item.id}">
        <span class="nav-icon">${item.icon}</span>
        <span>${item.label}</span>
      </button>`
    )
    .join("");

  sidebarNav.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchView(btn.dataset.nav);
      closeSidebar();
    });
  });

  document.querySelectorAll("[data-nav]").forEach((el) => {
    if (el.closest("#sidebarNav")) return;
    el.addEventListener("click", () => switchView(el.dataset.nav));
  });
}

function switchView(viewId) {
  const allowed = (NAV_CONFIG[currentRole] || []).map((i) => i.id);
  const target = allowed.includes(viewId) ? viewId : allowed[0];

  document.querySelectorAll(".view-section").forEach((sec) => sec.classList.add("hidden"));
  document.getElementById(`view-${target}`)?.classList.remove("hidden");

  sidebarNav.querySelectorAll(".nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.nav === target);
  });

  const meta = (NAV_CONFIG[currentRole] || []).find((i) => i.id === target);
  pageTitle.textContent = meta ? meta.title : "Workspace";
}

// Auth & Role Guard
onAuthStateChanged(auth, async (user) => {
  cleanupListeners();
  if (!user) {
    window.location.replace("./index.html");
    return;
  }

  currentUser = user;
  loaderText.textContent = "Checking role & access...";

  try {
    const adminSnap = await getDoc(doc(db, "admins", user.uid));
    if (adminSnap.exists()) {
      currentRole = "admin";
      currentProfile = adminSnap.data();
    } else {
      const traineeSnap = await getDoc(doc(db, "trainees", user.uid));
      if (!traineeSnap.exists() || traineeSnap.data().active !== true) {
        await signOut(auth);
        window.location.replace("./index.html");
        return;
      }
      currentRole = "trainee";
      currentProfile = traineeSnap.data();
    }

    setupUserUI();
    buildSidebar();
    await loadUserPreferences();
    subscribeToData();

    appLoader.classList.add("hidden");
    appShell.classList.remove("hidden");

    switchView(currentRole === "admin" ? "dashboard" : "my-services");
  } catch (err) {
    console.error(err);
    loaderText.textContent = "Access denied or network error. Redirecting...";
    setTimeout(async () => {
      await signOut(auth);
      window.location.replace("./index.html");
    }, 1500);
  }
});

function setupUserUI() {
  const displayName = currentProfile?.name || currentUser.email.split("@")[0];
  document.getElementById("roleBadge").textContent = currentRole === "admin" ? "Admin" : "Trainee";
  document.getElementById("sidebarUserName").textContent = displayName;
  document.getElementById("sidebarUserEmail").textContent = currentUser.email;
  document.getElementById("sidebarAvatar").textContent = displayName.charAt(0).toUpperCase();

  if (currentRole === "admin") {
    document.getElementById("openAddTutorialBtn")?.classList.remove("hidden");
  }

  if (currentRole === "trainee") {
    document.getElementById("profileName").textContent = displayName;
    document.getElementById("profileEmail").textContent = currentUser.email;
    document.getElementById("profileAvatar").textContent = displayName.charAt(0).toUpperCase();
    const statusEl = document.getElementById("profileStatus");
    statusEl.textContent = currentProfile?.active ? "Active Account" : "Disabled";
    statusEl.className = `badge ${currentProfile?.active ? "badge-success" : "badge-danger"}`;
    document.getElementById("profileCreated").textContent = formatDate(currentProfile?.createdAt);
  }
}

function formatDate(ts) {
  if (!ts) return "—";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString();
}

// Per-User Service View Preferences
async function loadUserPreferences() {
  const localKey = `portal_prefs_${currentUser.uid}`;
  const localSaved = localStorage.getItem(localKey);
  if (localSaved) {
    try {
      userPrefs = { ...userPrefs, ...JSON.parse(localSaved) };
    } catch {}
  }

  try {
    const prefSnap = await getDoc(doc(db, "userPreferences", currentUser.uid));
    if (prefSnap.exists()) {
      userPrefs = { ...userPrefs, ...prefSnap.data() };
      localStorage.setItem(localKey, JSON.stringify(userPrefs));
    }
  } catch {
    // Fallback to localStorage if offline
  }

  applyPreferencesToUI();
}

function applyPreferencesToUI() {
  const viewGridBtn = document.getElementById("viewGridBtn");
  const viewListBtn = document.getElementById("viewListBtn");
  const iconSizeSelect = document.getElementById("iconSizeSelect");
  const gridColsSelect = document.getElementById("gridColsSelect");
  const colsPrefGroup = document.getElementById("columnsPrefGroup");

  viewGridBtn.classList.toggle("active", userPrefs.viewMode === "grid");
  viewListBtn.classList.toggle("active", userPrefs.viewMode === "list");
  colsPrefGroup.classList.toggle("hidden", userPrefs.viewMode === "list");
  iconSizeSelect.value = userPrefs.iconSize;
  gridColsSelect.value = userPrefs.gridCols;

  renderServicesDisplay();
}

async function savePreferences() {
  const localKey = `portal_prefs_${currentUser.uid}`;
  localStorage.setItem(localKey, JSON.stringify(userPrefs));
  try {
    await setDoc(doc(db, "userPreferences", currentUser.uid), userPrefs, { merge: true });
  } catch {
    // Local preference still works
  }
}

document.getElementById("viewGridBtn")?.addEventListener("click", () => {
  userPrefs.viewMode = "grid";
  applyPreferencesToUI();
  savePreferences();
});
document.getElementById("viewListBtn")?.addEventListener("click", () => {
  userPrefs.viewMode = "list";
  applyPreferencesToUI();
  savePreferences();
});
document.getElementById("iconSizeSelect")?.addEventListener("change", (e) => {
  userPrefs.iconSize = e.target.value;
  renderServicesDisplay();
  savePreferences();
});
document.getElementById("gridColsSelect")?.addEventListener("change", (e) => {
  userPrefs.gridCols = e.target.value;
  renderServicesDisplay();
  savePreferences();
});
document.getElementById("serviceSearchInput")?.addEventListener("input", renderServicesDisplay);
document.getElementById("serviceCategoryFilter")?.addEventListener("change", renderServicesDisplay);

// Firestore Subscriptions
function subscribeToData() {
  // Services (everyone)
  const unsubServices = onSnapshot(
    collection(db, "services"),
    (snap) => {
      servicesList = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      servicesList.sort((a, b) => Number(a.serial || 0) - Number(b.serial || 0));
      populateCategoryFilter();
      renderServicesDisplay();
      if (currentRole === "admin") renderManageServicesTable();
      updateStats();
    },
    (err) => showToast("Failed to load services: " + err.message, true)
  );
  unsubscribers.push(unsubServices);

  // Tutorials (everyone)
  const unsubTutorials = onSnapshot(
    collection(db, "tutorials"),
    (snap) => {
      tutorialsList = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      tutorialsList.sort((a, b) => Number(a.serial || 0) - Number(b.serial || 0));
      renderTutorials();
      updateStats();
    },
    (err) => showToast("Failed to load tutorials: " + err.message, true)
  );
  unsubscribers.push(unsubTutorials);

  // Trainees (admin only)
  if (currentRole === "admin") {
    const unsubTrainees = onSnapshot(
      collection(db, "trainees"),
      (snap) => {
        traineesList = snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
        traineesList.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
        renderManageTraineesTable();
        updateStats();
      },
      (err) => showToast("Failed to load trainees: " + err.message, true)
    );
    unsubscribers.push(unsubTrainees);
  }
}

function updateStats() {
  if (currentRole !== "admin") return;
  document.getElementById("statTotalTrainees").textContent = traineesList.length;
  document.getElementById("statActiveTrainees").textContent = traineesList.filter((t) => t.active === true).length;
  document.getElementById("statTotalServices").textContent = servicesList.length;
  document.getElementById("statTotalTutorials").textContent = tutorialsList.length;
}

// Render My Services
function populateCategoryFilter() {
  const select = document.getElementById("serviceCategoryFilter");
  const datalist = document.getElementById("categorySuggestions");
  const currentVal = select.value;

  const categories = [...new Set(servicesList.map((s) => (s.category || "").trim()).filter(Boolean))].sort();

  select.innerHTML = `<option value="all">All Categories</option>` +
    categories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
  if (categories.includes(currentVal)) select.value = currentVal;

  datalist.innerHTML = categories.map((c) => `<option value="${escapeHtml(c)}"></option>`).join("");
}

function renderServicesDisplay() {
  const container = document.getElementById("servicesDisplayContainer");
  const emptyState = document.getElementById("servicesEmptyState");
  const query = (document.getElementById("serviceSearchInput")?.value || "").trim().toLowerCase();
  const cat = document.getElementById("serviceCategoryFilter")?.value || "all";

  const filtered = servicesList.filter((s) => {
    const matchesCat = cat === "all" || (s.category || "") === cat;
    const matchesQuery =
      !query ||
      (s.name || "").toLowerCase().includes(query) ||
      (s.category || "").toLowerCase().includes(query);
    return matchesCat && matchesQuery;
  });

  const modeClass = userPrefs.viewMode === "list" ? "services-list" : `services-grid cols-${userPrefs.gridCols}`;
  container.className = `${modeClass} size-${userPrefs.iconSize}`;

  if (filtered.length === 0) {
    container.innerHTML = "";
    emptyState.classList.remove("hidden");
    return;
  }
  emptyState.classList.add("hidden");

  container.innerHTML = filtered
    .map((s) => {
      const iconHtml = s.iconBase64
        ? `<img src="${s.iconBase64}" alt="${escapeHtml(s.name)}" class="service-icon" />`
        : `<div class="service-icon-fallback">${escapeHtml((s.name || "?").charAt(0).toUpperCase())}</div>`;

      return `
        <a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer" class="service-card">
          ${iconHtml}
          <div class="service-meta">
            <div class="service-name">${escapeHtml(s.name)}</div>
            <span class="service-cat">${escapeHtml(s.category || "General")}</span>
          </div>
        </a>`;
    })
    .join("");
}

// Canvas Icon Compressor: 128x128, preserves transparency, < 50 KB base64
async function compressIconToBase64(file, maxBytes = 50 * 1024) {
  const img = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, 128, 128);

  // Fit inside 128x128 keeping aspect ratio
  const scale = Math.min(128 / img.width, 128 / img.height);
  const w = Math.round(img.width * scale);
  const h = Math.round(img.height * scale);
  const x = Math.round((128 - w) / 2);
  const y = Math.round((128 - h) / 2);
  ctx.drawImage(img, x, y, w, h);

  const byteLengthFromDataUrl = (dataUrl) => {
    const base64 = dataUrl.split(",")[1] || "";
    return Math.ceil((base64.length * 3) / 4);
  };

  // 1. Try PNG first (best for crisp transparency)
  let dataUrl = canvas.toDataURL("image/png");
  if (byteLengthFromDataUrl(dataUrl) <= maxBytes) {
    return { dataUrl, bytes: byteLengthFromDataUrl(dataUrl), format: "PNG" };
  }

  // 2. Try WebP with decreasing quality (preserves transparency)
  for (let q = 0.85; q >= 0.25; q -= 0.1) {
    dataUrl = canvas.toDataURL("image/webp", q);
    const bytes = byteLengthFromDataUrl(dataUrl);
    if (bytes <= maxBytes && dataUrl.startsWith("data:image/webp")) {
      return { dataUrl, bytes, format: "WebP" };
    }
  }

  // 3. Fallback: scale down canvas dimensions slightly if still > 50KB
  for (const dim of [96, 80, 64]) {
    canvas.width = dim;
    canvas.height = dim;
    const c = canvas.getContext("2d");
    c.clearRect(0, 0, dim, dim);
    const s = Math.min(dim / img.width, dim / img.height);
    const dw = Math.round(img.width * s);
    const dh = Math.round(img.height * s);
    c.drawImage(img, Math.round((dim - dw) / 2), Math.round((dim - dh) / 2), dw, dh);
    dataUrl = canvas.toDataURL("image/png");
    const bytes = byteLengthFromDataUrl(dataUrl);
    if (bytes <= maxBytes) {
      return { dataUrl, bytes, format: `PNG ${dim}x${dim}` };
    }
  }

  throw new Error("Could not compress icon below 50 KB. Please choose a simpler image.");
}

// Manage Services (Admin)
function renderManageServicesTable() {
  const tbody = document.getElementById("manageServicesTableBody");
  const warningEl = document.getElementById("duplicateSerialWarning");

  // Detect duplicate serial numbers
  const serialCounts = {};
  servicesList.forEach((s) => {
    const key = Number(s.serial);
    serialCounts[key] = (serialCounts[key] || 0) + 1;
  });
  const hasDuplicates = Object.values(serialCounts).some((count) => count > 1);
  warningEl.classList.toggle("hidden", !hasDuplicates);

  tbody.innerHTML = servicesList
    .map((s) => {
      const isDup = serialCounts[Number(s.serial)] > 1;
      const iconCell = s.iconBase64
        ? `<img src="${s.iconBase64}" alt="" class="table-icon" />`
        : `<span class="text-muted">—</span>`;
      return `
        <tr class="${isDup ? "row-duplicate" : ""}">
          <td><strong>${escapeHtml(s.serial)}</strong> ${isDup ? "⚠️" : ""}</td>
          <td>${iconCell}</td>
          <td>${escapeHtml(s.name)}</td>
          <td>${escapeHtml(s.category || "")}</td>
          <td><a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(s.url)}</a></td>
          <td class="text-right">
            <div class="action-btns">
              <button type="button" class="btn btn-sm" data-edit-service="${s.id}">Edit</button>
              <button type="button" class="btn btn-sm btn-danger" data-delete-service="${s.id}">Delete</button>
            </div>
          </td>
        </tr>`;
    })
    .join("");

  tbody.querySelectorAll("[data-edit-service]").forEach((btn) => {
    btn.addEventListener("click", () => openServiceModal(btn.dataset.editService));
  });
  tbody.querySelectorAll("[data-delete-service]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const svc = servicesList.find((x) => x.id === btn.dataset.deleteService);
      if (!svc) return;
      openConfirmModal(
        "Delete Service",
        `Delete "${svc.name}"? This cannot be undone.`,
        false,
        async () => {
          await deleteDoc(doc(db, "services", svc.id));
          showToast("Service deleted.");
        }
      );
    });
  });
}

function openServiceModal(serviceId = null) {
  const form = document.getElementById("serviceForm");
  form.reset();
  pendingIconBase64 = null;

  const preview = document.getElementById("serviceIconPreview");
  const placeholder = document.getElementById("serviceIconPlaceholder");
  const clearBtn = document.getElementById("clearIconBtn");
  const feedback = document.getElementById("iconSizeFeedback");

  if (serviceId) {
    const svc = servicesList.find((s) => s.id === serviceId);
    if (!svc) return;
    document.getElementById("serviceModalTitle").textContent = "Edit Online Service";
    document.getElementById("serviceId").value = svc.id;
    document.getElementById("serviceSerial").value = svc.serial;
    document.getElementById("serviceName").value = svc.name;
    document.getElementById("serviceCategory").value = svc.category || "";
    document.getElementById("serviceUrl").value = svc.url;

    if (svc.iconBase64) {
      preview.src = svc.iconBase64;
      preview.classList.remove("hidden");
      placeholder.classList.add("hidden");
      clearBtn.classList.remove("hidden");
      feedback.textContent = "Current icon loaded.";
    } else {
      preview.classList.add("hidden");
      placeholder.classList.remove("hidden");
      clearBtn.classList.add("hidden");
      feedback.textContent = "No icon set.";
    }
  } else {
    document.getElementById("serviceModalTitle").textContent = "Add Online Service";
    document.getElementById("serviceId").value = "";
    const maxSerial = servicesList.reduce((max, s) => Math.max(max, Number(s.serial || 0)), 0);
    document.getElementById("serviceSerial").value = maxSerial + 1;
    preview.classList.add("hidden");
    placeholder.classList.remove("hidden");
    clearBtn.classList.add("hidden");
    feedback.textContent = "Supports PNG, WebP, JPG, SVG (transparency preserved).";
  }

  openModal("serviceModal");
}

document.getElementById("openAddServiceBtn")?.addEventListener("click", () => openServiceModal(null));

document.getElementById("serviceIconInput")?.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const feedback = document.getElementById("iconSizeFeedback");
  const preview = document.getElementById("serviceIconPreview");
  const placeholder = document.getElementById("serviceIconPlaceholder");
  const clearBtn = document.getElementById("clearIconBtn");

  try {
    feedback.textContent = "Compressing icon...";
    const result = await compressIconToBase64(file);
    pendingIconBase64 = result.dataUrl;
    preview.src = result.dataUrl;
    preview.classList.remove("hidden");
    placeholder.classList.add("hidden");
    clearBtn.classList.remove("hidden");
    feedback.textContent = `Saved as ${result.format} (${(result.bytes / 1024).toFixed(1)} KB)`;
  } catch (err) {
    pendingIconBase64 = null;
    feedback.textContent = err.message;
    showToast(err.message, true);
  }
});

document.getElementById("clearIconBtn")?.addEventListener("click", () => {
  pendingIconBase64 = "";
  document.getElementById("serviceIconInput").value = "";
  document.getElementById("serviceIconPreview").classList.add("hidden");
  document.getElementById("serviceIconPlaceholder").classList.remove("hidden");
  document.getElementById("clearIconBtn").classList.add("hidden");
  document.getElementById("iconSizeFeedback").textContent = "Icon will be removed on save.";
});

document.getElementById("serviceForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = document.getElementById("saveServiceBtn");
  btn.disabled = true;

  const id = document.getElementById("serviceId").value;
  const serial = Number(document.getElementById("serviceSerial").value);
  const name = document.getElementById("serviceName").value.trim();
  const category = document.getElementById("serviceCategory").value.trim();
  const url = document.getElementById("serviceUrl").value.trim();

  // Warn about duplicate serial number
  const duplicate = servicesList.find((s) => Number(s.serial) === serial && s.id !== id);
  if (duplicate) {
    const proceed = window.confirm(
      `Warning: Serial number ${serial} is already used by "${duplicate.name}". Save anyway?`
    );
    if (!proceed) {
      btn.disabled = false;
      return;
    }
  }

  try {
    if (id) {
      const existing = servicesList.find((s) => s.id === id);
      let iconBase64 = existing?.iconBase64 || "";
      if (pendingIconBase64 !== null) iconBase64 = pendingIconBase64;

      await updateDoc(doc(db, "services", id), {
        serial,
        name,
        category,
        url,
        iconBase64,
        updatedAt: serverTimestamp()
      });
      showToast("Service updated.");
    } else {
      const newRef = doc(collection(db, "services"));
      await setDoc(newRef, {
        serial,
        name,
        category,
        url,
        iconBase64: pendingIconBase64 || "",
        createdAt: serverTimestamp()
      });
      showToast("Service added.");
    }
    closeModal("serviceModal");
  } catch (err) {
    showToast("Failed to save service: " + err.message, true);
  } finally {
    btn.disabled = false;
  }
});

// Manage Trainees (Admin)
document.getElementById("traineeSearchInput")?.addEventListener("input", renderManageTraineesTable);
document.getElementById("traineeStatusFilter")?.addEventListener("change", renderManageTraineesTable);

function renderManageTraineesTable() {
  const tbody = document.getElementById("manageTraineesTableBody");
  const query = (document.getElementById("traineeSearchInput")?.value || "").trim().toLowerCase();
  const statusFilter = document.getElementById("traineeStatusFilter")?.value || "all";

  const filtered = traineesList.filter((t) => {
    const matchesStatus =
      statusFilter === "all" ||
      (statusFilter === "active" && t.active === true) ||
      (statusFilter === "disabled" && t.active !== true);
    const matchesQuery =
      !query ||
      (t.name || "").toLowerCase().includes(query) ||
      (t.email || "").toLowerCase().includes(query);
    return matchesStatus && matchesQuery;
  });

  tbody.innerHTML = filtered
    .map((t) => {
      const isActive = t.active === true;
      return `
        <tr>
          <td><strong>${escapeHtml(t.name || "")}</strong></td>
          <td>${escapeHtml(t.email || "")}</td>
          <td>
            <span class="badge ${isActive ? "badge-success" : "badge-danger"}">
              ${isActive ? "Active" : "Disabled"}
            </span>
          </td>
          <td>${formatDate(t.createdAt)}</td>
          <td class="text-right">
            <div class="action-btns">
              <button type="button" class="btn btn-sm" data-edit-trainee="${t.uid}">Edit</button>
              <button type="button" class="btn btn-sm" data-toggle-trainee="${t.uid}">
                ${isActive ? "Disable" : "Enable"}
              </button>
              <button type="button" class="btn btn-sm btn-danger" data-delete-trainee="${t.uid}">Delete</button>
            </div>
          </td>
        </tr>`;
    })
    .join("");

  tbody.querySelectorAll("[data-edit-trainee]").forEach((btn) => {
    btn.addEventListener("click", () => openTraineeModal(btn.dataset.editTrainee));
  });

  tbody.querySelectorAll("[data-toggle-trainee]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const trainee = traineesList.find((x) => x.uid === btn.dataset.toggleTrainee);
      if (!trainee) return;
      try {
        await updateDoc(doc(db, "trainees", trainee.uid), {
          active: !trainee.active,
          updatedAt: serverTimestamp()
        });
        showToast(trainee.active ? "Trainee disabled." : "Trainee enabled.");
      } catch (err) {
        showToast("Update failed: " + err.message, true);
      }
    });
  });

  tbody.querySelectorAll("[data-delete-trainee]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const trainee = traineesList.find((x) => x.uid === btn.dataset.deleteTrainee);
      if (!trainee) return;
      openConfirmModal(
        "Delete Trainee Profile",
        `Remove profile for "${trainee.name}" (${trainee.email})? Security rules will immediately block all access.`,
        true,
        async () => {
          await deleteDoc(doc(db, "trainees", trainee.uid));
          showToast("Trainee profile deleted. Remember to remove Auth user in Firebase Console.");
        }
      );
    });
  });
}

function openTraineeModal(uid = null) {
  const form = document.getElementById("traineeForm");
  form.reset();

  const emailInput = document.getElementById("traineeEmail");
  const passInput = document.getElementById("traineePassword");
  const emailGroup = document.getElementById("traineeEmailGroup");
  const passGroup = document.getElementById("traineePasswordGroup");

  if (uid) {
    const t = traineesList.find((x) => x.uid === uid);
    if (!t) return;
    document.getElementById("traineeModalTitle").textContent = "Edit Trainee";
    document.getElementById("traineeUid").value = t.uid;
    document.getElementById("traineeName").value = t.name || "";
    document.getElementById("traineeActive").checked = t.active === true;
    emailGroup.classList.add("hidden");
    passGroup.classList.add("hidden");
    emailInput.required = false;
    passInput.required = false;
  } else {
    document.getElementById("traineeModalTitle").textContent = "Create Trainee Account";
    document.getElementById("traineeUid").value = "";
    document.getElementById("traineeActive").checked = true;
    emailGroup.classList.remove("hidden");
    passGroup.classList.remove("hidden");
    emailInput.required = true;
    passInput.required = true;
  }

  openModal("traineeModal");
}

document.getElementById("openAddTraineeBtn")?.addEventListener("click", () => openTraineeModal(null));

document.getElementById("traineeForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = document.getElementById("saveTraineeBtn");
  btn.disabled = true;

  const uid = document.getElementById("traineeUid").value;
  const name = document.getElementById("traineeName").value.trim();
  const active = document.getElementById("traineeActive").checked;

  try {
    if (uid) {
      await updateDoc(doc(db, "trainees", uid), {
        name,
        active,
        updatedAt: serverTimestamp()
      });
      showToast("Trainee updated.");
    } else {
      const email = document.getElementById("traineeEmail").value.trim();
      const password = document.getElementById("traineePassword").value;

      // Create user on secondaryAuth so primary Admin session stays intact
      const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
      const newUid = cred.user.uid;

      await setDoc(doc(db, "trainees", newUid), {
        name,
        email,
        role: "trainee",
        active,
        createdAt: serverTimestamp(),
        createdBy: currentUser.uid
      });

      // Sign out secondaryAuth only
      await signOut(secondaryAuth);
      showToast(`Trainee account created for ${email}.`);
    }
    closeModal("traineeModal");
  } catch (err) {
    showToast("Failed to save trainee: " + err.message, true);
  } finally {
    btn.disabled = false;
  }
});

// Tutorials (YouTube, youtu.be, Shorts, MP4)
function getYouTubeEmbedUrl(url) {
  if (!url) return null;
  try {
    const u = new URL(url.trim(), window.location.href);
    const host = u.hostname.replace(/^www\./, "");
    let videoId = null;

    if (host === "youtu.be") {
      videoId = u.pathname.split("/").filter(Boolean)[0];
    } else if (host === "youtube.com" || host === "m.youtube.com") {
      if (u.pathname.startsWith("/shorts/")) {
        videoId = u.pathname.split("/shorts/")[1]?.split("/")[0];
      } else if (u.pathname.startsWith("/embed/")) {
        videoId = u.pathname.split("/embed/")[1]?.split("/")[0];
      } else {
        videoId = u.searchParams.get("v");
      }
    }

    if (videoId && /^[a-zA-Z0-9_-]{6,}$/.test(videoId)) {
      return `https://www.youtube-nocookie.com/embed/${videoId}`;
    }
  } catch {}
  return null;
}

function renderTutorials() {
  const grid = document.getElementById("tutorialsGrid");
  const empty = document.getElementById("tutorialsEmptyState");

  if (tutorialsList.length === 0) {
    grid.innerHTML = "";
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");

  grid.innerHTML = tutorialsList
    .map((t) => {
      const ytEmbed = getYouTubeEmbedUrl(t.videoUrl);
      const playerHtml = ytEmbed
        ? `<iframe src="${escapeHtml(ytEmbed)}" title="${escapeHtml(t.title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen loading="lazy"></iframe>`
        : `<video src="${escapeHtml(t.videoUrl)}" controls preload="metadata"></video>`;

      const adminActions =
        currentRole === "admin"
          ? `
          <div class="tutorial-actions">
            <button type="button" class="btn btn-sm" data-edit-tutorial="${t.id}">Edit</button>
            <button type="button" class="btn btn-sm btn-danger" data-delete-tutorial="${t.id}">Delete</button>
          </div>`
          : "";

      return `
        <article class="tutorial-card">
          <div class="video-wrapper">${playerHtml}</div>
          <div class="tutorial-body">
            <div class="tutorial-top">
              <span class="tutorial-serial">#${escapeHtml(t.serial)}</span>
              <h3 class="tutorial-title">${escapeHtml(t.title)}</h3>
            </div>
            <p class="tutorial-desc">${escapeHtml(t.description || "")}</p>
            ${adminActions}
          </div>
        </article>`;
    })
    .join("");

  if (currentRole === "admin") {
    grid.querySelectorAll("[data-edit-tutorial]").forEach((btn) => {
      btn.addEventListener("click", () => openTutorialModal(btn.dataset.editTutorial));
    });
    grid.querySelectorAll("[data-delete-tutorial]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tut = tutorialsList.find((x) => x.id === btn.dataset.deleteTutorial);
        if (!tut) return;
        openConfirmModal(
          "Delete Tutorial",
          `Delete tutorial "${tut.title}"?`,
          false,
          async () => {
            await deleteDoc(doc(db, "tutorials", tut.id));
            showToast("Tutorial deleted.");
          }
        );
      });
    });
  }
}

function openTutorialModal(tutorialId = null) {
  const form = document.getElementById("tutorialForm");
  form.reset();

  if (tutorialId) {
    const t = tutorialsList.find((x) => x.id === tutorialId);
    if (!t) return;
    document.getElementById("tutorialModalTitle").textContent = "Edit Video Tutorial";
    document.getElementById("tutorialId").value = t.id;
    document.getElementById("tutorialSerial").value = t.serial;
    document.getElementById("tutorialTitle").value = t.title;
    document.getElementById("tutorialDesc").value = t.description || "";
    document.getElementById("tutorialVideoUrl").value = t.videoUrl;
  } else {
    document.getElementById("tutorialModalTitle").textContent = "Add Video Tutorial";
    document.getElementById("tutorialId").value = "";
    const maxSerial = tutorialsList.reduce((max, t) => Math.max(max, Number(t.serial || 0)), 0);
    document.getElementById("tutorialSerial").value = maxSerial + 1;
  }

  openModal("tutorialModal");
}

document.getElementById("openAddTutorialBtn")?.addEventListener("click", () => openTutorialModal(null));

document.getElementById("tutorialForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = document.getElementById("saveTutorialBtn");
  btn.disabled = true;

  const id = document.getElementById("tutorialId").value;
  const serial = Number(document.getElementById("tutorialSerial").value);
  const title = document.getElementById("tutorialTitle").value.trim();
  const description = document.getElementById("tutorialDesc").value.trim();
  const videoUrl = document.getElementById("tutorialVideoUrl").value.trim();

  try {
    if (id) {
      await updateDoc(doc(db, "tutorials", id), {
        serial,
        title,
        description,
        videoUrl,
        updatedAt: serverTimestamp()
      });
      showToast("Tutorial updated.");
    } else {
      const newRef = doc(collection(db, "tutorials"));
      await setDoc(newRef, {
        serial,
        title,
        description,
        videoUrl,
        createdAt: serverTimestamp()
      });
      showToast("Tutorial added.");
    }
    closeModal("tutorialModal");
  } catch (err) {
    showToast("Failed to save tutorial: " + err.message, true);
  } finally {
    btn.disabled = false;
  }
});

// Profile Password Reset
document.getElementById("profileResetPasswordBtn")?.addEventListener("click", async () => {
  try {
    await sendPasswordResetEmail(auth, currentUser.email);
    showToast(`Password reset email sent to ${currentUser.email}.`);
  } catch (err) {
    showToast("Could not send email: " + err.message, true);
  }
});

// Modals & Confirm Delete
function openModal(id) {
  document.getElementById(id)?.classList.remove("hidden");
}
function closeModal(id) {
  document.getElementById(id)?.classList.add("hidden");
}

document.querySelectorAll("[data-close-modal]").forEach((el) => {
  el.addEventListener("click", () => closeModal(el.dataset.closeModal));
});

function openConfirmModal(title, message, showTraineeNote, onConfirm) {
  document.getElementById("confirmModalTitle").textContent = title;
  document.getElementById("confirmModalMessage").textContent = message;
  document.getElementById("confirmTraineeNote").classList.toggle("hidden", !showTraineeNote);
  pendingDeleteAction = onConfirm;
  openModal("confirmModal");
}

document.getElementById("confirmDeleteBtn")?.addEventListener("click", async () => {
  if (!pendingDeleteAction) return;
  const btn = document.getElementById("confirmDeleteBtn");
  btn.disabled = true;
  try {
    await pendingDeleteAction();
    closeModal("confirmModal");
  } catch (err) {
    showToast("Delete failed: " + err.message, true);
  } finally {
    btn.disabled = false;
    pendingDeleteAction = null;
  }
});

initTheme();
import { auth, db } from "./firebase-config.js";
import {
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/11.2.0/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/11.2.0/firebase-firestore.js";

const loginForm = document.getElementById("loginForm");
const resetForm = document.getElementById("resetForm");
const showResetBtn = document.getElementById("showResetBtn");
const backToLoginBtn = document.getElementById("backToLoginBtn");
const authAlert = document.getElementById("authAlert");
const authSubtitle = document.getElementById("authSubtitle");
const loginSubmitBtn = document.getElementById("loginSubmitBtn");
const resetSubmitBtn = document.getElementById("resetSubmitBtn");

function applyThemeMode(mode) {
  const valid = ["light", "dark", "system"].includes(mode) ? mode : "system";
  localStorage.setItem("portal_theme_mode", valid);
  const resolved =
    valid === "system"
      ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
      : valid;
  document.documentElement.setAttribute("data-theme", resolved);
  document.documentElement.setAttribute("data-theme-mode", valid);
  document.querySelectorAll("[data-theme-mode]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.themeMode === valid);
  });
}

document.querySelectorAll("[data-theme-mode]").forEach((btn) => {
  btn.addEventListener("click", () => applyThemeMode(btn.dataset.themeMode));
});

window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if ((localStorage.getItem("portal_theme_mode") || "system") === "system") {
    applyThemeMode("system");
  }
});

applyThemeMode(localStorage.getItem("portal_theme_mode") || "system");

function showAlert(message, type = "error") {
  authAlert.textContent = message;
  authAlert.className = `alert alert-${type}`;
  authAlert.classList.remove("hidden");
}

function hideAlert() {
  authAlert.classList.add("hidden");
}

function setLoading(btn, loading) {
  btn.disabled = loading;
  btn.querySelector(".spinner")?.classList.toggle("hidden", !loading);
}

showResetBtn?.addEventListener("click", () => {
  hideAlert();
  loginForm.classList.add("hidden");
  resetForm.classList.remove("hidden");
  authSubtitle.textContent = "Enter your email to receive a reset link";
});

backToLoginBtn?.addEventListener("click", () => {
  hideAlert();
  resetForm.classList.add("hidden");
  loginForm.classList.remove("hidden");
  authSubtitle.textContent = "Sign in to access your training workspace";
});

let isSigningIn = false;
onAuthStateChanged(auth, async (user) => {
  if (!user || isSigningIn) return;
  try {
    const adminSnap = await getDoc(doc(db, "admins", user.uid));
    if (adminSnap.exists()) {
      window.location.replace("./app.html");
      return;
    }
    const traineeSnap = await getDoc(doc(db, "trainees", user.uid));
    if (traineeSnap.exists() && traineeSnap.data().active === true) {
      window.location.replace("./app.html");
      return;
    }
    await signOut(auth);
  } catch {}
});

loginForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  hideAlert();
  isSigningIn = true;
  setLoading(loginSubmitBtn, true);

  const email = document.getElementById("loginEmail").value.trim();
  const password = document.getElementById("loginPassword").value;

  try {
    const cred = await signInWithEmailAndPassword(auth, email, password);
    const uid = cred.user.uid;

    const adminSnap = await getDoc(doc(db, "admins", uid));
    if (adminSnap.exists()) {
      window.location.replace("./app.html");
      return;
    }

    const traineeSnap = await getDoc(doc(db, "trainees", uid));
    if (!traineeSnap.exists()) {
      await signOut(auth);
      showAlert("Your trainee profile has been removed. Contact your administrator.");
      return;
    }

    if (traineeSnap.data().active !== true) {
      await signOut(auth);
      showAlert("Your account is currently disabled. Contact your administrator.");
      return;
    }

    window.location.replace("./app.html");
  } catch (err) {
    const code = err.code || "";
    if (code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found") {
      showAlert("Invalid email or password.");
    } else if (code === "auth/too-many-requests") {
      showAlert("Too many failed attempts. Please wait a few minutes and try again.");
    } else {
      showAlert(err.message || "Sign-in failed.");
    }
  } finally {
    isSigningIn = false;
    setLoading(loginSubmitBtn, false);
  }
});

resetForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  hideAlert();
  setLoading(resetSubmitBtn, true);

  const email = document.getElementById("resetEmail").value.trim();
  try {
    await sendPasswordResetEmail(auth, email);
    showAlert("Password reset email sent. Check your inbox (and spam folder).", "success");
  } catch (err) {
    showAlert(err.message || "Could not send password reset email.");
  } finally {
    setLoading(resetSubmitBtn, false);
  }
});
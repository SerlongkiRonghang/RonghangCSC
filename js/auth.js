import { auth, db } from "./firebase-config.js";
import {
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/11.2.0/firebase-auth.js";
import {
  doc,
  getDoc
} from "https://www.gstatic.com/firebasejs/11.2.0/firebase-firestore.js";

const loginForm = document.getElementById("loginForm");
const resetForm = document.getElementById("resetForm");
const showResetBtn = document.getElementById("showResetBtn");
const backToLoginBtn = document.getElementById("backToLoginBtn");
const authAlert = document.getElementById("authAlert");
const authSubtitle = document.getElementById("authSubtitle");
const loginSubmitBtn = document.getElementById("loginSubmitBtn");
const resetSubmitBtn = document.getElementById("resetSubmitBtn");
const themeToggleAuth = document.getElementById("themeToggleAuth");

// Theme toggle
themeToggleAuth?.addEventListener("click", () => {
  const current = document.documentElement.getAttribute("data-theme") || "light";
  const next = current === "light" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem("portal_theme", next);
});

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
  authSubtitle.textContent = "Sign in to access your workspace";
});

// Check if already logged in and authorized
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
    // User has no active profile -> sign out
    await signOut(auth);
  } catch {
    // Ignore transient errors on login screen
  }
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

    // 1. Check Admin
    const adminSnap = await getDoc(doc(db, "admins", uid));
    if (adminSnap.exists()) {
      window.location.replace("./app.html");
      return;
    }

    // 2. Check Trainee
    const traineeSnap = await getDoc(doc(db, "trainees", uid));
    if (!traineeSnap.exists()) {
      await signOut(auth);
      showAlert("Your trainee profile has been removed. Contact your administrator.");
      return;
    }

    const traineeData = traineeSnap.data();
    if (traineeData.active !== true) {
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
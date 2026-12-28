// Firebase Modular SDK v11.x (Free Spark Plan: Auth + Firestore only)
import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/11.2.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.2.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.2.0/firebase-firestore.js";

// TODO: Replace with your actual Firebase project configuration
export const firebaseConfig = {
  apiKey: "AIzaSyCPgO8dCJs8K_0l2AKzGqOs2W-sJ9djWW0",
  authDomain: "ronghangenterprise-trainee.firebaseapp.com",
  projectId: "ronghangenterprise-trainee",
  storageBucket: "ronghangenterprise-trainee.firebasestorage.app",
  messagingSenderId: "531507593427",
  appId: "1:531507593427:web:bbb4e7b062684c956dd426",
  measurementId: "G-CD6SMSB3ZR"
};

// Primary app for Admin/Trainee session
export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

// Secondary app instance so Admin can create Trainee accounts
// without signing out of the Admin's primary session
const secondaryAppName = "SecondaryTraineeCreator";
const secondaryApp =
  getApps().find((a) => a.name === secondaryAppName) ||
  initializeApp(firebaseConfig, secondaryAppName);

export const secondaryAuth = getAuth(secondaryApp);
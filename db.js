// db.js — Module Firestore pour CRIMSON QUIZ
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js";
import {
  getFirestore,
  collection,
  addDoc,
  getDocs,
  query,
  orderBy,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBr0g_OiXpzqPGCO4SiIQ5XHL7eqb63uEA",
  authDomain: "crimson-quiz.firebaseapp.com",
  projectId: "crimson-quiz",
  storageBucket: "crimson-quiz.firebasestorage.app",
  messagingSenderId: "375316476098",
  appId: "1:375316476098:web:27a1b62d6bde4b75414b5b"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const LEADERBOARD_COLLECTION = "leaderboard";

export async function saveScore({ name, score, total, categorie, difficulte }) {
  const safeTotal = Math.max(1, Math.min(Number(total) || 10, 100));
  const safeScore = Math.max(0, Math.min(Number(score) || 0, safeTotal));

  const payload = {
    name: String(name || "CRIMSON").trim().slice(0, 24) || "CRIMSON",
    score: safeScore,
    total: safeTotal,
    categorie: String(categorie || "General").trim().slice(0, 40),
    difficulte: String(difficulte || "Moyen").trim().slice(0, 20),
    createdAt: serverTimestamp()
  };

  const ref = await addDoc(collection(db, LEADERBOARD_COLLECTION), payload);
  return { id: ref.id, ...payload };
}

export async function fetchLeaderboard(maxResults = 20) {
  const safeLimit = Math.max(1, Math.min(Number(maxResults) || 20, 100));
  const q = query(
    collection(db, LEADERBOARD_COLLECTION),
    orderBy("score", "desc"),
    limit(safeLimit)
  );

  const snapshot = await getDocs(q);
  return snapshot.docs.map((doc, index) => ({
    rank: index + 1,
    id: doc.id,
    ...doc.data()
  }));
}

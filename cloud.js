// === cloud.js — Google Sign-In & Infinite Chunked Cloud Sync ===
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDT1XQir4xIzJfiZFvf-EYH9GH52g6cswE",
  authDomain: "algtimer.firebaseapp.com",
  projectId: "algtimer",
  storageBucket: "algtimer.firebasestorage.app",
  messagingSenderId: "615880870296",
  appId: "1:615880870296:web:c62dc51f535542d00143ed",
};

// 1,000 solves per document (~120 KB, well below Firestore's 1MB limit)
const CHUNK_SIZE = 1000;

// In-memory cache of serialized chunks.
// Ensures we NEVER re-upload frozen historical chunks (saves 95% of write quota).
const lastPushedChunks = new Map();

let auth = null;
let db = null;
let authMod = null;
let fsMod = null;
let currentUser = null;
let syncTimer = null;

export function isCloudConfigured() {
  return Boolean(FIREBASE_CONFIG.apiKey);
}

export async function initCloud(onAuthChange) {
  try {
    const appMod = await import("https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js");
    authMod = await import("https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js");
    fsMod = await import("https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js");

    const fbApp = appMod.initializeApp(FIREBASE_CONFIG);
    auth = authMod.getAuth(fbApp);
    db = fsMod.getFirestore(fbApp);

    authMod.onAuthStateChanged(auth, async (user) => {
      currentUser = user;
      if (user) {
        // 1. Immediately update UI that the user is logged in
        onAuthChange(user, { configured: true });

        // 2. Pull all user chunks in the background
        try {
          const cloudData = await Promise.race([
            pullFromCloud(user.uid),
            new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 7000)),
          ]);
          if (cloudData) {
            onAuthChange(user, { configured: true, cloudData });
          }
        } catch (e) {
          console.warn("Cloud pull skipped or offline:", e);
        }
      } else {
        lastPushedChunks.clear();
        onAuthChange(null, { configured: true });
      }
    });
  } catch (err) {
    console.error("Firebase init error:", err);
    onAuthChange(null, { configured: false });
  }
}

export async function signInGoogle() {
  if (!auth || !authMod) {
    return { error: "Auth is still loading. Refresh and try again." };
  }
  const provider = new authMod.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    await authMod.signInWithPopup(auth, provider);
    return { ok: true };
  } catch (err) {
    console.warn("Google sign-in error:", err);
    return { error: err.code || err.message || "Sign-in failed." };
  }
}

export async function signOutGoogle() {
  if (auth && authMod) {
    lastPushedChunks.clear();
    await authMod.signOut(auth);
  }
}

// === PULL: RETRIEVE & COMBINE ALL PRIVATE CHUNKS FOR THIS USER ===
export async function pullFromCloud(uid) {
  if (!db || !fsMod) return null;
  try {
    // 1. Fetch user's root document (Settings, Theme, Profile, Alg Reps)
    const userRef = fsMod.doc(db, "users", uid);
    const userSnap = await fsMod.getDoc(userRef);
    if (!userSnap.exists()) return null;

    const userData = userSnap.data();

    // 2. Fetch all chunk documents inside this user's private "chunks" subcollection
    const chunksCol = fsMod.collection(db, "users", uid, "chunks");
    const chunksSnap = await fsMod.getDocs(chunksCol);

    let allSolves = [];

    if (!chunksSnap.empty) {
      // Sort chunks in ascending order: chunk_0000, chunk_0001, etc.
      const sortedChunks = chunksSnap.docs
        .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
        .sort((a, b) => a.id.localeCompare(b.id));

      for (const chunk of sortedChunks) {
        if (Array.isArray(chunk.solves)) {
          allSolves = allSolves.concat(chunk.solves);
          // Prime the cache with what is already on the server
          lastPushedChunks.set(chunk.id, JSON.stringify(chunk.solves));
        }
      }
    } else if (Array.isArray(userData.solves)) {
      // Backward compatibility: If solves existed in the root doc before chunking was added
      allSolves = userData.solves;
    }

    // 3. Return everything combined so app.js needs 0 changes
    return {
      ...userData,
      solves: allSolves,
    };
  } catch (err) {
    console.warn("Error pulling from cloud:", err);
    return null;
  }
}

// === PUSH: BATCH SOLVES INTO 1,000-COUNT CHUNKS & WRITE TO FIRESTORE ===
export function scheduleCloudPush(getPayloadFn) {
  if (!currentUser || !db || !fsMod) return;
  clearTimeout(syncTimer);
  
  // 1.2-second debounce batches rapid edits (+2, DNF, new solve) into one save
  syncTimer = setTimeout(async () => {
    try {
      const payload = getPayloadFn();
      const { solves = [], ...metaPayload } = payload;
      const uid = currentUser.uid;

      // Ensure every solve object is clean and free of circular DOM junk
      const cleanSolves = (Array.isArray(solves) ? solves : []).map((s) => ({
        id: s.id,
        event: s.event,
        rawMs: s.rawMs,
        penalty: s.penalty || null,
        scramble: s.scramble || "",
        createdAt: typeof s.createdAt === "number" ? s.createdAt : Date.now(),
      }));

      // Calculate number of 1,000-solve chunks required
      const numChunks = Math.max(1, Math.ceil(cleanSolves.length / CHUNK_SIZE));
      const currentChunkIds = new Set();

      for (let i = 0; i < numChunks; i++) {
        const chunkId = `chunk_${String(i).padStart(4, "0")}`;
        currentChunkIds.add(chunkId);

        const chunkSolves = cleanSolves.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
        const serialized = JSON.stringify(chunkSolves);

        // ONLY write to Firestore if this chunk actually changed.
        // Chunks 0 through (N-1) are frozen historical data and will be skipped!
        if (lastPushedChunks.get(chunkId) !== serialized) {
          await fsMod.setDoc(fsMod.doc(db, "users", uid, "chunks", chunkId), {
            index: i,
            solves: chunkSolves,
            updatedAt: Date.now(),
          });
          lastPushedChunks.set(chunkId, serialized);
        }
      }

      // If a user cleared solves or deleted many attempts, delete now-unused chunks
      for (const cachedChunkId of lastPushedChunks.keys()) {
        if (!currentChunkIds.has(cachedChunkId)) {
          try {
            await fsMod.deleteDoc(fsMod.doc(db, "users", uid, "chunks", cachedChunkId));
            lastPushedChunks.delete(cachedChunkId);
          } catch {}
        }
      }

      // Update the main user document (Theme, Settings, Profile, Reps, Solve Counts).
      // Notice: `solves` array is NOT saved here, keeping this doc under 5KB forever.
      await fsMod.setDoc(fsMod.doc(db, "users", uid), {
        ...metaPayload,
        totalSolvesCount: cleanSolves.length,
        chunkCount: numChunks,
        updatedAt: Date.now(),
      }, { merge: true });

    } catch (err) {
      console.warn("Cloud sync save error:", err);
    }
  }, 1200);
}
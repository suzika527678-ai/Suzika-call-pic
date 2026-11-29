import { initializeApp, getApps, getApp } from 'firebase/app';
import { 
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  CACHE_SIZE_UNLIMITED,
  collection, 
  doc, 
  onSnapshot, 
  setDoc, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  getDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  writeBatch
} from 'firebase/firestore';

export const firebaseConfig = {
  apiKey: "AIzaSyAUpa-fB_19rJikt32YrfLxZD5MUJbEf9o",
  authDomain: "suzika-call-pic.firebaseapp.com",
  projectId: "suzika-call-pic",
  storageBucket: "suzika-call-pic.firebasestorage.app",
  messagingSenderId: "234829978977",
  appId: "1:234829978977:web:e818627a428c5b1b03b920",
  measurementId: "G-PXPLE27797"
};

// Initialize Firebase safely with persistent IndexedDB local cache for instant startup
export const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

function createFirestoreInstance() {
  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
        cacheSizeBytes: CACHE_SIZE_UNLIMITED,
      }),
    });
  } catch {
    return getFirestore(app);
  }
}

export const db = createFirestoreInstance();

// Firestore collections references
export const photosCollection = collection(db, 'photos');
export const videosCollection = collection(db, 'videos');
export const videoFilesCollection = collection(db, 'videoFiles');
export const videoChunksCollection = collection(db, 'videoChunks');
export const commentsCollection = collection(db, 'comments');
export const messagesCollection = collection(db, 'adminMessages');
export const configDoc = doc(db, 'settings', 'bannerConfig');

export { 
  collection, 
  doc, 
  onSnapshot, 
  setDoc, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  getDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  writeBatch
};

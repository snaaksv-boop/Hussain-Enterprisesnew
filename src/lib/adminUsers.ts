import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  sendEmailVerification,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';

export interface CloudAdminRecord {
  uid: string;
  email: string;
  name: string;
  role: 'owner' | 'admin';
  createdAt?: { toDate?: () => Date } | null;
}

export async function listCloudAdminUsers(): Promise<CloudAdminRecord[]> {
  const path = 'admins';
  try {
    const snap = await getDocs(query(collection(db, 'admins'), limit(50)));
    return snap.docs.map((d) => {
      const data = d.data() as Omit<CloudAdminRecord, 'uid'>;
      return {
        uid: d.id,
        email: data.email || '',
        name: data.name || '',
        role: data.role || 'admin',
        createdAt: data.createdAt,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

/**
 * Creates a new Firebase Auth employee account using a temporary secondary app
 * instance so the currently signed-in owner session is never disturbed, then
 * grants ERP access by registering the new UID in `/admins/{uid}`.
 */
export async function createEmployeeAccount(params: {
  name: string;
  email: string;
  password: string;
}): Promise<{ uid: string; email: string; name: string }> {
  const cleanName = params.name.trim().slice(0, 120);
  const cleanEmail = params.email.trim().toLowerCase().slice(0, 120);
  if (!cleanName || !cleanEmail || params.password.length < 8) {
    throw new Error('Name, valid email, and a password of at least 8 characters are required.');
  }

  const secondaryApp = initializeApp(firebaseConfig, `he-emp-creator-${Date.now()}`);
  const secondaryAuth = getAuth(secondaryApp);
  let createdUid = '';

  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, params.password);
    createdUid = cred.user.uid;
    try {
      await updateProfile(cred.user, { displayName: cleanName });
    } catch { /* non-fatal */ }
    try {
      await sendEmailVerification(cred.user);
    } catch { /* non-fatal */ }
  } finally {
    try { await signOut(secondaryAuth); } catch { /* ignore */ }
    try { await deleteApp(secondaryApp); } catch { /* ignore */ }
  }

  const adminDocPath = `admins/${createdUid}`;
  try {
    await setDoc(doc(db, 'admins', createdUid), {
      email: cleanEmail,
      name: cleanName,
      role: 'admin',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, adminDocPath);
  }

  return { uid: createdUid, email: cleanEmail, name: cleanName };
}

export async function revokeEmployeeAccess(uid: string): Promise<void> {
  const path = `admins/${uid}`;
  try {
    await deleteDoc(doc(db, 'admins', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

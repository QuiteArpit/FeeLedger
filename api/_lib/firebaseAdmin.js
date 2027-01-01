import fs from 'node:fs';
import path from 'node:path';
import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { isTfwPetitioner } from '../../src/constants/feeTables.js';
import { isAdminRole, isFounderRole } from '../../src/constants/roles.js';
import { formatDateDdMmYyyy } from '../../src/utils/dateFormat.js';

function loadServiceAccountCredential() {
  // 1. Prefer local git-ignored service-account JSON file if present (avoids .env escaping issues)
  const cwd = process.cwd();
  const localJson = fs
    .readdirSync(cwd)
    .find((f) => /firebase-adminsdk|serviceAccount/i.test(f) && f.endsWith('.json'));
  if (localJson) {
    const cred = JSON.parse(fs.readFileSync(path.join(cwd, localJson), 'utf8'));
    if (cred.private_key && typeof cred.private_key === 'string') {
      cred.private_key = cred.private_key.replace(/\\n/g, '\n');
    }
    return cred;
  }

  // 2. Otherwise use FIREBASE_SERVICE_ACCOUNT_JSON (for Vercel / production env)
  let raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if ((raw.startsWith("'") && raw.endsWith("'")) || (raw.startsWith('"') && raw.endsWith('"'))) {
    raw = raw.slice(1, -1).trim();
  }
  if (raw && raw.endsWith('.json') && fs.existsSync(raw)) {
    raw = fs.readFileSync(raw, 'utf8');
  }
  if (!raw) return null;

  if (!raw.startsWith('{')) {
    try {
      const decoded = Buffer.from(raw, 'base64').toString('utf8').trim();
      if (decoded.startsWith('{')) raw = decoded;
    } catch {
      // fall through
    }
  }

  let cred;
  try {
    cred = JSON.parse(raw);
  } catch {
    throw new Error(
      'Invalid FIREBASE_SERVICE_ACCOUNT_JSON. Paste single-line JSON in Vercel or place *firebase-adminsdk*.json in the project root.'
    );
  }

  if (cred.private_key && typeof cred.private_key === 'string') {
    cred.private_key = cred.private_key.replace(/\\n/g, '\n');
  }
  return cred;
}

function initAdmin() {
  if (getApps().length > 0) return getApp();

  const cred = loadServiceAccountCredential();
  if (cred) {
    return initializeApp({
      credential: cert(cred),
      projectId: cred.project_id || 'core0-legal',
    });
  }

  return initializeApp({
    projectId: process.env.VITE_FIREBASE_PROJECT_ID || 'core0-legal',
  });
}

export function getAdminServices() {
  const app = initAdmin();
  return { auth: getAuth(app), db: getFirestore(app) };
}

export async function verifyBearerToken(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) throw new Error('Missing Authorization Bearer token.');
  const { auth } = getAdminServices();
  return auth.verifyIdToken(token);
}

export async function getParentGroupsMap(db) {
  const subToParent = new Map();
  try {
    const snap = await db.collection('settings').doc('parentGroups').get();
    const groups = snap.exists && Array.isArray(snap.data().groups) ? snap.data().groups : [];
    for (const g of groups) {
      const parentName = String(g?.name || '').trim();
      if (!parentName || !Array.isArray(g.subGroups)) continue;
      for (const sub of g.subGroups) {
        const cleanSub = String(sub || '').trim();
        if (cleanSub) subToParent.set(cleanSub, parentName);
      }
    }
  } catch {
    // ignore
  }
  return subToParent;
}

export async function getActiveUserCollections(db) {
  const cols = ['users'];
  try {
    const grp = await db.collection('settings').doc('groups').get();
    if (grp.exists && Array.isArray(grp.data().activeGroups)) {
      for (const g of grp.data().activeGroups) {
        if (g && !cols.includes(g)) cols.push(g);
      }
    }
  } catch {
    // fallback to ['users']
  }
  return cols;
}

/**
 * Loads all petitioner documents once across `users` and `activeGroups` (deduplicated by doc id).
 */
export async function loadAllPetitioners(db) {
  const cols = await getActiveUserCollections(db);
  const snaps = await Promise.all(
    cols.map((col) =>
      db
        .collection(col)
        .get()
        .then((snap) => ({ col, snap }))
        .catch(() => null)
    )
  );

  const seen = new Set();
  const list = [];
  for (const entry of snaps) {
    if (!entry?.snap) continue;
    for (const d of entry.snap.docs) {
      if (seen.has(d.id)) continue;
      seen.add(d.id);
      list.push({ id: d.id, collectionName: entry.col, ...d.data() });
    }
  }
  return list;
}

export async function loadPetitionerByUid(db, uid, email) {
  const cols = await getActiveUserCollections(db);

  for (const col of cols) {
    const docSnap = await db.collection(col).doc(uid).get().catch(() => null);
    if (docSnap && docSnap.exists) return { id: docSnap.id, collectionName: col, ...docSnap.data() };
  }

  for (const col of cols) {
    const byUid = await db.collection(col).where('uid', '==', uid).limit(1).get().catch(() => null);
    if (byUid && !byUid.empty) {
      return { id: byUid.docs[0].id, collectionName: col, ...byUid.docs[0].data() };
    }
    if (email) {
      const trimmedEmail = String(email).trim();
      const lowerEmail = trimmedEmail.toLowerCase();
      const emailCandidates = lowerEmail !== trimmedEmail ? [trimmedEmail, lowerEmail] : [trimmedEmail];
      const emailFields = ['email', 'Email', 'Contact Email', 'authEmail'];
      for (const field of emailFields) {
        for (const val of emailCandidates) {
          const hit = await db.collection(col).where(field, '==', val).limit(1).get().catch(() => null);
          if (hit && !hit.empty) {
            return { id: hit.docs[0].id, collectionName: col, ...hit.docs[0].data() };
          }
        }
      }
    }
  }
  return null;
}

/**
 * Extracts normalized contact/academic/petition fields from a raw Firestore petitioner record.
 */
export function normalizePetitionerRecord(data = {}) {
  const email = String(
    data.email || data.Email || data['Contact Email'] || data.authEmail || ''
  ).trim();
  const department = String(data.department || data.dept || data.branch || '');
  return {
    id: data.id,
    uid: String(data.uid || data.id || ''),
    name: data.fullName || data.name || 'Petitioner',
    email,
    phone: String(data.phone || data.contactNo || data.mobile || ''),
    collegeRoll: String(data.collegeRoll || ''),
    universityRoll: String(data.universityRoll || data.rollNo || ''),
    parentName: String(
      data.fatherName ||
        data.fathersName ||
        data['Father Name'] ||
        data["Father's Name"] ||
        data.parentName ||
        data.guardianName ||
        ''
    ).trim(),
    gender: String(data.Gender || data.gender || '').trim(),
    isTfw: isTfwPetitioner(data),
    department,
    petitionGroup: String(
      data.groupId || data.group || data.phase || data.petitionNumber || data.collectionName || ''
    ),
    address: String(
      data.address || data.Address || data.addressDetails?.full || data.addressDetails?.street || ''
    ).trim(),
    dob: formatDateDdMmYyyy(data.dob || data['Date of Birth'] || data.dateOfBirth || ''),
    dateOfAdmission: formatDateDdMmYyyy(
      data.dateOfAdmission || data.admissionDate || data['Date of Admission'] || ''
    ),
    caseSerialNumber: data.caseSerialNumber || data.serialNumber || '',
  };
}

export function isAdminUser(userRecord, decodedToken) {
  return isAdminRole(userRecord, decodedToken);
}

export function isFounderUser(userRecord, decodedToken) {
  return isFounderRole(userRecord, decodedToken);
}

export async function findWhitelistEntry(db, { uid, docId, email } = {}) {
  return findOverrideEntry(db, 'fee_refund_whitelist', { uid, docId, email });
}

export async function findReceiptBypassEntry(db, { uid, docId, email } = {}) {
  return findOverrideEntry(db, 'fee_refund_receipt_bypass', { uid, docId, email });
}

export async function findCustomFeeEntry(db, { uid, docId, email } = {}) {
  return findOverrideEntry(db, 'fee_refund_custom_fees', { uid, docId, email });
}

async function findOverrideEntry(db, collectionName, { uid, docId, email } = {}) {
  const col = db.collection(collectionName);
  if (uid) {
    const byUid = await col.doc(String(uid)).get().catch(() => null);
    if (byUid && byUid.exists) return { id: byUid.id, ...byUid.data() };
  }
  if (docId && String(docId) !== String(uid || '')) {
    const byDocId = await col.doc(String(docId)).get().catch(() => null);
    if (byDocId && byDocId.exists) return { id: byDocId.id, ...byDocId.data() };
  }
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (cleanEmail) {
    const byEmail = await col.where('email', '==', cleanEmail).limit(1).get().catch(() => null);
    if (byEmail && !byEmail.empty) {
      return { id: byEmail.docs[0].id, ...byEmail.docs[0].data() };
    }
  }
  return null;
}

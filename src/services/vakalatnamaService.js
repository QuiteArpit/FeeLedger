import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { auth, db } from '../firebase.js';
export { resolveAdminRole } from '../constants/roles.js';
export { evaluatePetitionerEligibility } from '../constants/eligibility.js';

/**
 * Strictly READ-ONLY service against existing core0-legal Firestore collections.
 * Never performs writes on users, settings, or global_settings.
 */

let cachedUserCollections = null;
let cachedParentGroups = null;

export async function getParentGroupsMap() {
  if (cachedParentGroups) return cachedParentGroups;
  try {
    const snap = await getDoc(doc(db, 'settings', 'parentGroups'));
    const groups = snap.exists() && Array.isArray(snap.data().groups) ? snap.data().groups : [];
    const subToParent = new Map();
    for (const g of groups) {
      const parentName = String(g?.name || '').trim();
      if (!parentName || !Array.isArray(g.subGroups)) continue;
      for (const sub of g.subGroups) {
        const cleanSub = String(sub || '').trim();
        if (cleanSub) subToParent.set(cleanSub, parentName);
      }
    }
    cachedParentGroups = subToParent;
    return subToParent;
  } catch {
    return new Map();
  }
}

export async function resolveCollegeNameForSubGroup(subGroup) {
  const clean = String(subGroup || '').trim();
  if (!clean) return '';
  const map = await getParentGroupsMap();
  return map.get(clean) || '';
}

export async function getActiveUserCollections() {
  if (cachedUserCollections) return cachedUserCollections;
  const cols = ['users'];
  try {
    const snap = await getDoc(doc(db, 'settings', 'groups'));
    if (snap.exists() && Array.isArray(snap.data().activeGroups)) {
      for (const g of snap.data().activeGroups) {
        if (g && !cols.includes(g)) cols.push(g);
      }
    }
    cachedUserCollections = cols;
  } catch {
    // Fallback to ['users'] without caching so post-auth calls can retry
  }
  return cols;
}

function extractEmail(rawData = {}) {
  return (
    rawData.email ||
    rawData.Email ||
    rawData['Contact Email'] ||
    rawData.authEmail ||
    ''
  ).trim();
}

function extractAddress(rawData = {}) {
  return String(
    rawData.address ||
      rawData.Address ||
      rawData.addressDetails?.full ||
      rawData.addressDetails?.street ||
      ''
  ).trim();
}

function extractSubGroup(rawData = {}, collectionName = '') {
  return String(
    rawData.groupId ||
      rawData.group ||
      rawData.phase ||
      rawData.petitionNumber ||
      collectionName ||
      ''
  ).trim();
}

async function queryCollectionsInParallel(cols, buildQuery) {
  const snaps = await Promise.all(
    cols.map((colName) =>
      getDocs(buildQuery(collection(db, colName))).catch(() => null)
    )
  );
  for (let i = 0; i < snaps.length; i++) {
    const snap = snaps[i];
    if (snap && !snap.empty) {
      return { docSnap: snap.docs[0], collectionName: cols[i] };
    }
  }
  return null;
}

/**
 * Mirrors portal/client.js findUserByRoll() across all activeGroups + users.
 */
export async function findUserByRoll(rollInput) {
  const trimmed = String(rollInput || '').trim();
  if (!trimmed) throw new Error('Please enter your College or University Roll Number.');

  const cols = await getActiveUserCollections();
  const rollNum = Number(trimmed);
  const isNum = !Number.isNaN(rollNum) && trimmed !== '';

  const queries = [
    queryCollectionsInParallel(cols, (c) => query(c, where('collegeRoll', '==', trimmed), limit(1))),
    ...(isNum ? [queryCollectionsInParallel(cols, (c) => query(c, where('collegeRoll', '==', rollNum), limit(1)))] : []),
    queryCollectionsInParallel(cols, (c) => query(c, where('universityRoll', '==', trimmed), limit(1))),
    ...(isNum ? [queryCollectionsInParallel(cols, (c) => query(c, where('universityRoll', '==', rollNum), limit(1)))] : []),
    queryCollectionsInParallel(cols, (c) => query(c, where('rollNo', '==', trimmed), limit(1))),
    ...(isNum ? [queryCollectionsInParallel(cols, (c) => query(c, where('rollNo', '==', rollNum), limit(1)))] : []),
  ];

  const results = await Promise.all(queries);
  for (const hit of results) {
    if (hit) {
      const data = hit.docSnap.data();
      return {
        id: hit.docSnap.id,
        collectionName: hit.collectionName,
        ...data,
        email: extractEmail(data),
      };
    }
  }

  // Fallback: direct document ID lookup across collections
  for (const colName of cols) {
    const docSnap = await getDoc(doc(db, colName, trimmed)).catch(() => null);
    if (docSnap && docSnap.exists()) {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        collectionName: colName,
        ...data,
        email: extractEmail(data),
      };
    }
  }

  throw new Error('Roll Number not found in Vakalatnama database.');
}

export async function loginWithRollAndPassword(rollInput, password) {
  if (!password) throw new Error('Please enter your password.');
  const userRecord = await findUserByRoll(rollInput);
  if (!userRecord.email) {
    throw new Error('No email is linked to this Roll Number. Please contact the Core 0 team.');
  }
  const cred = await signInWithEmailAndPassword(auth, userRecord.email, password);
  return { firebaseUser: cred.user, userRecord };
}

/**
 * Loads the signed-in user's petitioner record across activeGroups + users.
 */
export async function loadPetitionerProfile(firebaseUser) {
  if (!firebaseUser) return null;
  const cols = await getActiveUserCollections();

  // 1. Direct UID lookup across collections
  for (const colName of cols) {
    const snap = await getDoc(doc(db, colName, firebaseUser.uid)).catch(() => null);
    if (snap && snap.exists()) {
      const data = snap.data();
      const subGroup = extractSubGroup(data, colName);
      const collegeName =
        (await resolveCollegeNameForSubGroup(subGroup)) ||
        String(data.collegeName || data.college || '').trim();
      return {
        id: snap.id,
        collectionName: colName,
        ...data,
        email: extractEmail(data) || firebaseUser.email,
        address: extractAddress(data),
        collegeName,
      };
    }
  }

  // 2. Query by uid or email
  const email = (firebaseUser.email || '').trim();
  const lowerEmail = email.toLowerCase();
  const checks = [
    queryCollectionsInParallel(cols, (c) => query(c, where('uid', '==', firebaseUser.uid), limit(1))),
    ...(email
      ? [
          queryCollectionsInParallel(cols, (c) => query(c, where('email', '==', email), limit(1))),
          queryCollectionsInParallel(cols, (c) => query(c, where('Email', '==', email), limit(1))),
          ...(lowerEmail !== email
            ? [queryCollectionsInParallel(cols, (c) => query(c, where('email', '==', lowerEmail), limit(1)))]
            : []),
        ]
      : []),
  ];

  const results = await Promise.all(checks);
  for (const hit of results) {
    if (hit) {
      const data = hit.docSnap.data();
      const subGroup = extractSubGroup(data, hit.collectionName);
      const collegeName =
        (await resolveCollegeNameForSubGroup(subGroup)) ||
        String(data.collegeName || data.college || '').trim();
      return {
        id: hit.docSnap.id,
        collectionName: hit.collectionName,
        ...data,
        email: extractEmail(data) || email,
        address: extractAddress(data),
        collegeName,
      };
    }
  }
  return null;
}

export async function fetchExistingClaim(uid) {
  if (!uid) return null;
  const snap = await getDoc(doc(db, 'fee_refund_claims', uid)).catch(() => null);
  return snap && snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

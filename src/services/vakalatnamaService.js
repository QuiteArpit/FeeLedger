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

/**
 * Strictly READ-ONLY service against existing core0-legal Firestore collections.
 * Never performs writes on users, settings, or global_settings.
 */

let cachedUserCollections = null;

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
  } catch {
    // Fallback to ['users'] if settings/groups is restricted
  }
  cachedUserCollections = cols;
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
      return { id: snap.id, collectionName: colName, ...data, email: extractEmail(data) || firebaseUser.email };
    }
  }

  // 2. Query by uid or email
  const email = (firebaseUser.email || '').trim();
  const checks = [
    queryCollectionsInParallel(cols, (c) => query(c, where('uid', '==', firebaseUser.uid), limit(1))),
    ...(email
      ? [
          queryCollectionsInParallel(cols, (c) => query(c, where('email', '==', email), limit(1))),
          queryCollectionsInParallel(cols, (c) => query(c, where('Email', '==', email), limit(1))),
        ]
      : []),
  ];

  const results = await Promise.all(checks);
  for (const hit of results) {
    if (hit) {
      const data = hit.docSnap.data();
      return { id: hit.docSnap.id, collectionName: hit.collectionName, ...data, email: extractEmail(data) || email };
    }
  }
  return null;
}

/**
 * Evaluates phase-wise contribution clearance and defaulter status
 * mirroring portal/client.js _getFinancialDetailsImpl().
 */
export function evaluatePetitionerEligibility(userRecord) {
  if (!userRecord) {
    return { eligible: false, netDue: 0, totalRequired: 0, totalPaid: 0, phases: [], reason: 'Petitioner record not found.' };
  }

  const realCollections = {};
  if (userRecord.collections && typeof userRecord.collections === 'object') {
    for (const [key, val] of Object.entries(userRecord.collections)) {
      if (!key.startsWith('_')) realCollections[key] = val;
    }
  }

  let totalRequired = 0;
  let totalPaid = 0;
  let totalDiscount = 0;
  const phases = [];

  for (const [collName, data] of Object.entries(realCollections)) {
    let collPaid = 0;
    let collDiscount = 0;
    let collFine = 0;

    if (data && Array.isArray(data.installments)) {
      for (const inst of data.installments) {
        const p = Number(inst.amountPaid) || Number(inst.amount) || 0;
        const d = Number(inst.discount) || 0;
        const f = Number(inst.fine) || 0;
        const st = String(inst.status || 'success').toLowerCase();
        const isWaiver = d > 0 && p === 0;
        if (['rejected', 'failed', 'deleted'].includes(st)) continue;
        if (['pending', 'unverified'].includes(st) && !isWaiver) continue;
        const effectiveP = d > 0 && p < d ? p + d : p;
        collPaid += effectiveP;
        collDiscount += d;
        collFine += f;
      }
    }

    const hasSummary = data?.summary && data.summary.totalRequired !== undefined;
    const collRequired = hasSummary
      ? Number(data.summary.totalRequired || 0)
      : Number(data?.requiredAmount || 0);

    const effectivePaid =
      hasSummary && (!data.installments || data.installments.length === 0)
        ? Number(data.summary.totalPaid || 0)
        : collPaid;
    const effectiveDisc =
      hasSummary && (!data.installments || data.installments.length === 0)
        ? Number(data.summary.totalDiscount || 0)
        : collDiscount;

    totalRequired += collRequired;
    totalPaid += effectivePaid;
    totalDiscount += effectiveDisc;

    const phaseDue = Math.max(0, collRequired - (effectivePaid + effectiveDisc));
    phases.push({
      id: collName,
      label: collName.replace(/_/g, ' '),
      required: collRequired,
      paid: effectivePaid + effectiveDisc,
      due: phaseDue,
      cleared: phaseDue <= 0,
    });
  }

  // Fallback if user has no nested collections object
  if (Object.keys(realCollections).length === 0) {
    totalPaid = Number(userRecord.amountPaid || 0);
  }

  let manualFineNet = 0;
  if (Array.isArray(userRecord.fineHistory)) {
    for (const entry of userRecord.fineHistory) {
      const amt = Number(entry.amount) || 0;
      if (entry.type === 'imposed') manualFineNet += amt;
      else if (entry.type === 'removed') manualFineNet -= amt;
    }
  }

  const netDue = Math.max(0, totalRequired - (totalPaid + totalDiscount)) + Math.max(0, manualFineNet);
  const flaggedDefaulter = userRecord.isDefaulter === true || userRecord.is_defaulter === true;
  const eligible = !flaggedDefaulter && netDue <= 0;

  return {
    eligible,
    netDue,
    totalRequired,
    totalPaid: totalPaid + totalDiscount,
    phases,
    reason: flaggedDefaulter
      ? 'Account is marked as a defaulter in the association registry.'
      : netDue > 0
      ? `Pending contribution dues of ₹${netDue.toLocaleString('en-IN')} detected.`
      : null,
  };
}

/**
 * Mirrors portal/client.js resolvePortalUserHierarchyRole().
 */
export function resolveAdminRole(userRecord) {
  if (!userRecord) return 'student';
  const email = String(userRecord.email || '').toLowerCase().trim();
  const rolls = [userRecord.collegeRoll, userRecord.universityRoll, userRecord.rollNo]
    .filter(Boolean)
    .map((r) => String(r).toLowerCase().trim());
  const role = String(userRecord.role || '').toLowerCase().trim();

  if (
    email === 'core0legalteam@gmail.com' ||
    rolls.includes('2303115') ||
    role === 'super admin' ||
    role === 'owner' ||
    role.includes('founder')
  ) {
    return 'founder';
  }
  if (role === 'core 0 admin' || role === 'admin' || role === 'core0_admin') {
    return 'admin';
  }
  return 'student';
}

export async function fetchExistingClaim(uid) {
  if (!uid) return null;
  const snap = await getDoc(doc(db, 'fee_refund_claims', uid)).catch(() => null);
  return snap && snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

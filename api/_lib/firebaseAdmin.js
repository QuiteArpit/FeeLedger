import admin from 'firebase-admin';

function initAdmin() {
  if (admin.apps.length > 0) return admin.app();

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (raw) {
    const cred = JSON.parse(raw);
    return admin.initializeApp({
      credential: admin.credential.cert(cred),
      projectId: cred.project_id || 'core0-legal',
    });
  }

  return admin.initializeApp({
    projectId: process.env.VITE_FIREBASE_PROJECT_ID || 'core0-legal',
  });
}

export function getAdminServices() {
  const app = initAdmin();
  return { auth: app.auth(), db: app.firestore() };
}

export async function verifyBearerToken(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) throw new Error('Missing Authorization Bearer token.');
  const { auth } = getAdminServices();
  return auth.verifyIdToken(token);
}

export async function loadPetitionerByUid(db, uid, email) {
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

  for (const col of cols) {
    const docSnap = await db.collection(col).doc(uid).get().catch(() => null);
    if (docSnap && docSnap.exists) return { id: docSnap.id, ...docSnap.data() };
  }

  for (const col of cols) {
    const byUid = await db.collection(col).where('uid', '==', uid).limit(1).get().catch(() => null);
    if (byUid && !byUid.empty) return { id: byUid.docs[0].id, ...byUid.docs[0].data() };
    if (email) {
      const byEmail = await db.collection(col).where('email', '==', email).limit(1).get().catch(() => null);
      if (byEmail && !byEmail.empty) return { id: byEmail.docs[0].id, ...byEmail.docs[0].data() };
    }
  }
  return null;
}

export function isAdminUser(userRecord, decodedToken) {
  const email = String(userRecord?.email || decodedToken?.email || '').toLowerCase().trim();
  const role = String(userRecord?.role || '').toLowerCase().trim();
  const rolls = [userRecord?.collegeRoll, userRecord?.universityRoll, userRecord?.rollNo]
    .filter(Boolean)
    .map((r) => String(r).toLowerCase().trim());

  return (
    email === 'core0legalteam@gmail.com' ||
    rolls.includes('2303115') ||
    role === 'super admin' ||
    role === 'owner' ||
    role.includes('founder') ||
    role === 'core 0 admin' ||
    role === 'admin' ||
    role === 'core0_admin'
  );
}

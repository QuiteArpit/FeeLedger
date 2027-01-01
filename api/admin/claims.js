import {
  getAdminServices,
  getParentGroupsMap,
  isAdminUser,
  loadAllPetitioners,
  loadPetitionerByUid,
  normalizePetitionerRecord,
  verifyBearerToken,
} from '../_lib/firebaseAdmin.js';
import { formatDateDdMmYyyy } from '../../src/utils/dateFormat.js';

const VALID_UID = /^[A-Za-z0-9_-]{1,128}$/;

export async function enrichClaimsWithPetitionerInfo(db, claims) {
  const needsEnrichment = claims.some(
    (c) =>
      !c.email ||
      !c.phone ||
      !c.petitionGroup ||
      !c.collegeName ||
      !c.address ||
      !c.dob ||
      !c.dateOfAdmission
  );
  if (!needsEnrichment || typeof loadAllPetitioners !== 'function') return claims;

  const [petitioners, parentMap] = await Promise.all([
    loadAllPetitioners(db),
    typeof getParentGroupsMap === 'function' ? getParentGroupsMap(db) : Promise.resolve(new Map()),
  ]);
  const byIdOrUid = new Map();
  const byEmail = new Map();

  for (const raw of petitioners) {
    const data = normalizePetitionerRecord(raw);
    byIdOrUid.set(data.id, data);
    if (data.uid) byIdOrUid.set(data.uid, data);
    const em = data.email.toLowerCase();
    if (em) byEmail.set(em, data);
  }

  return claims.map((c) => {
    const rec =
      byIdOrUid.get(String(c.uid || c.id || '')) ||
      byEmail.get(String(c.email || '').trim().toLowerCase());
    const subGroup = c.petitionGroup || rec?.petitionGroup || '';
    const collegeName = c.collegeName || parentMap.get(String(subGroup).trim()) || '';
    const address = c.address || rec?.address || '';
    return {
      ...c,
      email: c.email || rec?.email || '',
      phone: c.phone || rec?.phone || '',
      petitionGroup: subGroup,
      caseSerialNumber: c.caseSerialNumber || rec?.caseSerialNumber || '',
      collegeName,
      address,
      dob: formatDateDdMmYyyy(c.dob || rec?.dob || ''),
      dateOfAdmission: formatDateDdMmYyyy(c.dateOfAdmission || rec?.dateOfAdmission || ''),
    };
  });
}

export default async function handler(req, res) {
  let decoded;
  try {
    decoded = await verifyBearerToken(req);
  } catch (err) {
    return res.status(401).json({ error: err.message || 'Unauthorized' });
  }

  try {
    const { db } = getAdminServices();
    const userRecord = await loadPetitionerByUid(db, decoded.uid, decoded.email);

    if (!isAdminUser(userRecord, decoded)) {
      return res.status(403).json({ error: 'Admin access required.' });
    }

    if (req.method === 'GET') {
      const snap = await db.collection('fee_refund_claims').orderBy('updatedAt', 'desc').get();
      const rawClaims = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const claims = await enrichClaimsWithPetitionerInfo(db, rawClaims);
      return res.status(200).json({ claims });
    }

    if (req.method === 'PATCH') {
      const action = String(req.body?.action || '').trim();
      const now = new Date().toISOString();
      const actor = decoded.email || decoded.uid;

      if (action === 'unlock_all' || action === 'lock_all') {
        const unlockedForEdit = action === 'unlock_all';
        const snap = await db.collection('fee_refund_claims').get();
        const docs = snap.docs;
        for (let i = 0; i < docs.length; i += 400) {
          const batch = db.batch();
          for (const d of docs.slice(i, i + 400)) {
            batch.update(d.ref, {
              unlockedForEdit,
              unlockedAt: unlockedForEdit ? now : null,
              unlockedBy: unlockedForEdit ? actor : null,
              updatedAt: now,
            });
          }
          await batch.commit();
        }
        return res.status(200).json({ ok: true, count: docs.length, unlockedForEdit });
      }

      if (action === 'unlock' || action === 'lock') {
        const uid = req.body?.uid || req.query?.uid;
        if (!uid || !VALID_UID.test(String(uid))) {
          return res.status(400).json({ error: 'Invalid or missing uid.' });
        }
        const docRef = db.collection('fee_refund_claims').doc(String(uid));
        const docSnap = await docRef.get();
        if (!docSnap.exists) {
          return res.status(404).json({ error: 'Claim not found.' });
        }
        const unlockedForEdit = action === 'unlock';
        await docRef.update({
          unlockedForEdit,
          unlockedAt: unlockedForEdit ? now : null,
          unlockedBy: unlockedForEdit ? actor : null,
          updatedAt: now,
        });
        return res.status(200).json({ ok: true, uid: String(uid), unlockedForEdit });
      }

      return res.status(400).json({ error: 'Invalid PATCH action.' });
    }

    if (req.method === 'DELETE') {
      const uid = req.body?.uid || req.query?.uid;
      if (!uid || !VALID_UID.test(String(uid))) {
        return res.status(400).json({ error: 'Invalid or missing uid.' });
      }
      await db.collection('fee_refund_claims').doc(String(uid)).delete();
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Internal server error' });
  }
}

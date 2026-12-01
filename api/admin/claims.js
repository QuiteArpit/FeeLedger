import {
  getActiveUserCollections,
  getAdminServices,
  isAdminUser,
  loadPetitionerByUid,
  verifyBearerToken,
} from '../_lib/firebaseAdmin.js';

const VALID_UID = /^[A-Za-z0-9_-]{1,128}$/;

async function enrichClaimsWithPetitionerInfo(db, claims) {
  const needsEnrichment = claims.some((c) => !c.email || !c.phone || !c.petitionGroup);
  if (!needsEnrichment || typeof getActiveUserCollections !== 'function') return claims;

  const cols = await getActiveUserCollections(db);
  const byIdOrUid = new Map();
  const byEmail = new Map();

  const snaps = await Promise.all(
    cols.map((col) =>
      db
        .collection(col)
        .get()
        .then((snap) => ({ col, snap }))
        .catch(() => null)
    )
  );

  for (const entry of snaps) {
    if (!entry?.snap) continue;
    for (const d of entry.snap.docs) {
      const data = { id: d.id, collectionName: entry.col, ...d.data() };
      byIdOrUid.set(d.id, data);
      if (data.uid) byIdOrUid.set(String(data.uid), data);
      const em = String(
        data.email || data.Email || data['Contact Email'] || data.authEmail || ''
      )
        .trim()
        .toLowerCase();
      if (em) byEmail.set(em, data);
    }
  }

  return claims.map((c) => {
    if (c.email && c.phone && c.petitionGroup) return c;
    const rec =
      byIdOrUid.get(String(c.uid || c.id || '')) ||
      byEmail.get(String(c.email || '').trim().toLowerCase());
    if (!rec) return c;
    return {
      ...c,
      email:
        c.email || rec.email || rec.Email || rec['Contact Email'] || rec.authEmail || '',
      phone: c.phone || rec.phone || rec.contactNo || rec.mobile || '',
      petitionGroup:
        c.petitionGroup ||
        rec.group ||
        rec.phase ||
        rec.petitionNumber ||
        rec.collectionName ||
        '',
      caseSerialNumber:
        c.caseSerialNumber || rec.caseSerialNumber || rec.serialNumber || '',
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

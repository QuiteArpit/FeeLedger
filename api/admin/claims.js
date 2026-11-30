import {
  getAdminServices,
  isAdminUser,
  loadPetitionerByUid,
  verifyBearerToken,
} from '../_lib/firebaseAdmin.js';

const VALID_STATUSES = ['PENDING', 'ADJUSTED', 'REFUNDED', 'DISPUTED'];
const VALID_UID = /^[A-Za-z0-9_-]{1,128}$/;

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
      const claims = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      return res.status(200).json({ claims });
    }

    if (req.method === 'PATCH') {
      const { uid, adjustmentStatus } = req.body || {};
      if (!uid || !VALID_UID.test(String(uid)) || !VALID_STATUSES.includes(adjustmentStatus)) {
        return res.status(400).json({ error: 'Invalid uid or adjustmentStatus.' });
      }
      await db.collection('fee_refund_claims').doc(String(uid)).set(
        {
          adjustmentStatus,
          statusUpdatedBy: decoded.email || decoded.uid,
          statusUpdatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      return res.status(200).json({ ok: true });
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

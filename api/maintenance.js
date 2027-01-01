import {
  getAdminServices,
  isAdminUser,
  loadPetitionerByUid,
  verifyBearerToken,
} from './_lib/firebaseAdmin.js';

const DEFAULT_MESSAGE = 'Under Development or repairing';
const DOC_PATH = ['fee_refund_settings', 'maintenance'];

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method === 'GET') {
    try {
      const { db } = getAdminServices();
      const snap = await db.collection(DOC_PATH[0]).doc(DOC_PATH[1]).get();
      const data = snap.exists ? snap.data() || {} : {};
      return res.status(200).json({
        enabled: Boolean(data.enabled),
        message: String(data.message || DEFAULT_MESSAGE).trim() || DEFAULT_MESSAGE,
        updatedAt: data.updatedAt || null,
        updatedBy: data.updatedBy || null,
      });
    } catch {
      return res.status(200).json({
        enabled: false,
        message: DEFAULT_MESSAGE,
        updatedAt: null,
        updatedBy: null,
      });
    }
  }

  if (req.method === 'POST' || req.method === 'PUT') {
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

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const enabled = Boolean(body.enabled);
      const message = String(body.message || DEFAULT_MESSAGE).trim() || DEFAULT_MESSAGE;
      const updatedAt = new Date().toISOString();
      const updatedBy = String(userRecord?.email || decoded.email || decoded.uid || '');

      await db.collection(DOC_PATH[0]).doc(DOC_PATH[1]).set(
        {
          enabled,
          message,
          updatedAt,
          updatedBy,
        },
        { merge: true }
      );

      return res.status(200).json({
        ok: true,
        enabled,
        message,
        updatedAt,
        updatedBy,
      });
    } catch (err) {
      return res.status(500).json({ error: err.message || 'Failed to update maintenance status.' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}

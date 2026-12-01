import {
  findWhitelistEntry,
  getAdminServices,
  loadPetitionerByUid,
  verifyBearerToken,
} from '../_lib/firebaseAdmin.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const decoded = await verifyBearerToken(req);
    const { db } = getAdminServices();
    const userRecord = await loadPetitionerByUid(db, decoded.uid, decoded.email);
    const email =
      userRecord?.email ||
      userRecord?.Email ||
      userRecord?.['Contact Email'] ||
      userRecord?.authEmail ||
      decoded.email ||
      '';

    const entry = await findWhitelistEntry(db, {
      uid: decoded.uid,
      docId: userRecord?.id,
      email,
    });

    return res.status(200).json({
      whitelisted: Boolean(entry),
      entry: entry ? { reason: entry.reason || '', whitelistedAt: entry.whitelistedAt || '' } : null,
    });
  } catch (err) {
    return res.status(401).json({ error: err.message || 'Unauthorized' });
  }
}

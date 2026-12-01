import { evaluatePetitionerEligibility } from '../../src/constants/eligibility.js';
import {
  getActiveUserCollections,
  getAdminServices,
  isFounderUser,
  loadPetitionerByUid,
  verifyBearerToken,
} from '../_lib/firebaseAdmin.js';

const VALID_ID = /^[A-Za-z0-9_.-]{1,128}$/;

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

    if (!isFounderUser(userRecord, decoded)) {
      return res.status(403).json({ error: 'Founder / Super Admin access required.' });
    }

    const whitelistCol = db.collection('fee_refund_whitelist');

    if (req.method === 'GET') {
      const wlSnap = await whitelistCol.orderBy('whitelistedAt', 'desc').get();
      const whitelist = wlSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

      if (req.query?.includeDefaulters !== '1') {
        return res.status(200).json({ whitelist });
      }

      const whitelistedIds = new Set(whitelist.map((w) => String(w.id)));
      const whitelistedUids = new Set(whitelist.map((w) => String(w.uid || '')).filter(Boolean));
      const whitelistedEmails = new Set(
        whitelist.map((w) => String(w.email || '').trim().toLowerCase()).filter(Boolean)
      );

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

      const seenIds = new Set();
      const defaulters = [];
      for (const entry of snaps) {
        if (!entry?.snap) continue;
        for (const d of entry.snap.docs) {
          if (seenIds.has(d.id)) continue;
          seenIds.add(d.id);
          const data = { id: d.id, collectionName: entry.col, ...d.data() };
          const evalRes = evaluatePetitionerEligibility(data);
          if (evalRes.eligible) continue;

          const email = String(
            data.email || data.Email || data['Contact Email'] || data.authEmail || ''
          ).trim();
          const uid = String(data.uid || d.id);
          const alreadyWhitelisted =
            whitelistedIds.has(d.id) ||
            whitelistedIds.has(uid) ||
            whitelistedUids.has(uid) ||
            (email && whitelistedEmails.has(email.toLowerCase()));

          defaulters.push({
            id: d.id,
            uid,
            name: data.fullName || data.name || 'Petitioner',
            email,
            collegeRoll: String(data.collegeRoll || ''),
            universityRoll: String(data.universityRoll || data.rollNo || ''),
            department: String(data.department || data.dept || data.branch || ''),
            petitionGroup: String(
              data.group || data.phase || data.petitionNumber || data.collectionName || ''
            ),
            netDue: evalRes.netDue,
            eligibilityReason: evalRes.reason || '',
            alreadyWhitelisted: Boolean(alreadyWhitelisted),
          });
        }
      }

      defaulters.sort((a, b) => a.name.localeCompare(b.name));
      return res.status(200).json({ whitelist, defaulters });
    }

    if (req.method === 'POST') {
      const list = Array.isArray(req.body?.petitioners)
        ? req.body.petitioners
        : req.body?.petitioner
        ? [req.body.petitioner]
        : [];
      if (list.length === 0) {
        return res.status(400).json({ error: 'Select at least one petitioner to whitelist.' });
      }

      const reason = String(req.body?.reason || '').trim().slice(0, 300);
      const now = new Date().toISOString();
      const whitelistedBy =
        userRecord?.email || decoded.email || userRecord?.name || decoded.uid;

      const added = [];
      for (const p of list.slice(0, 100)) {
        const docId = String(p?.uid || p?.id || '').trim();
        if (!docId || !VALID_ID.test(docId)) continue;

        const docData = {
          uid: String(p?.uid || docId),
          petitionerDocId: String(p?.id || docId),
          name: String(p?.name || 'Petitioner').slice(0, 120),
          email: String(p?.email || '').trim().toLowerCase().slice(0, 160),
          collegeRoll: String(p?.collegeRoll || '').slice(0, 64),
          universityRoll: String(p?.universityRoll || '').slice(0, 64),
          department: String(p?.department || '').slice(0, 120),
          petitionGroup: String(p?.petitionGroup || '').slice(0, 80),
          netDue: Math.max(0, Math.round(Number(p?.netDue) || 0)),
          reason,
          whitelistedBy: String(whitelistedBy).slice(0, 160),
          whitelistedAt: now,
        };
        await whitelistCol.doc(docId).set(docData, { merge: true });
        added.push({ id: docId, ...docData });
      }

      return res.status(200).json({ ok: true, added });
    }

    if (req.method === 'DELETE') {
      const docId = String(req.body?.id || req.body?.uid || req.query?.id || '').trim();
      if (!docId || !VALID_ID.test(docId)) {
        return res.status(400).json({ error: 'Invalid or missing whitelist id.' });
      }
      await whitelistCol.doc(docId).delete();
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Internal server error' });
  }
}

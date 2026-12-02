import {
  getActiveUserCollections,
  getAdminServices,
  isAdminUser,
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

    if (!isAdminUser(userRecord, decoded)) {
      return res.status(403).json({ error: 'Admin access required.' });
    }

    const bypassCol = db.collection('fee_refund_receipt_bypass');

    if (req.method === 'GET') {
      const snap = await bypassCol.orderBy('addedAt', 'desc').get();
      const bypassList = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

      if (req.query?.includePetitioners !== '1') {
        return res.status(200).json({ bypassList });
      }

      const bypassedIds = new Set(bypassList.map((b) => String(b.id)));
      const bypassedUids = new Set(bypassList.map((b) => String(b.uid || '')).filter(Boolean));
      const bypassedEmails = new Set(
        bypassList.map((b) => String(b.email || '').trim().toLowerCase()).filter(Boolean)
      );

      const cols = await getActiveUserCollections(db);
      const snaps = await Promise.all(
        cols.map((col) =>
          db
            .collection(col)
            .get()
            .then((s) => ({ col, snap: s }))
            .catch(() => null)
        )
      );

      const seenIds = new Set();
      const petitioners = [];
      for (const entry of snaps) {
        if (!entry?.snap) continue;
        for (const d of entry.snap.docs) {
          if (seenIds.has(d.id)) continue;
          seenIds.add(d.id);
          const data = { id: d.id, collectionName: entry.col, ...d.data() };
          const email = String(
            data.email || data.Email || data['Contact Email'] || data.authEmail || ''
          ).trim();
          const uid = String(data.uid || d.id);
          const alreadyBypassed =
            bypassedIds.has(d.id) ||
            bypassedIds.has(uid) ||
            bypassedUids.has(uid) ||
            (email && bypassedEmails.has(email.toLowerCase()));

          petitioners.push({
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
            alreadyBypassed: Boolean(alreadyBypassed),
          });
        }
      }

      petitioners.sort((a, b) => a.name.localeCompare(b.name));
      return res.status(200).json({ bypassList, petitioners });
    }

    if (req.method === 'POST') {
      const list = Array.isArray(req.body?.petitioners)
        ? req.body.petitioners
        : req.body?.petitioner
        ? [req.body.petitioner]
        : [];
      if (list.length === 0) {
        return res.status(400).json({ error: 'Select at least one petitioner.' });
      }

      const reason = String(req.body?.reason || '').trim().slice(0, 300);
      const now = new Date().toISOString();
      const addedBy = userRecord?.email || decoded.email || userRecord?.name || decoded.uid;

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
          reason,
          addedBy: String(addedBy).slice(0, 160),
          addedAt: now,
        };
        await bypassCol.doc(docId).set(docData, { merge: true });
        added.push({ id: docId, ...docData });
      }

      return res.status(200).json({ ok: true, added });
    }

    if (req.method === 'DELETE') {
      const docId = String(req.body?.id || req.body?.uid || req.query?.id || '').trim();
      if (!docId || !VALID_ID.test(docId)) {
        return res.status(400).json({ error: 'Invalid or missing bypass id.' });
      }
      await bypassCol.doc(docId).delete();
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Internal server error' });
  }
}

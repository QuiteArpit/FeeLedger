import { mapDeptToStreamGroup } from '../../src/constants/feeTables.js';
import {
  getActiveUserCollections,
  getAdminServices,
  isAdminUser,
  loadPetitionerByUid,
  verifyBearerToken,
} from '../_lib/firebaseAdmin.js';

const VALID_ID = /^[A-Za-z0-9_.-]{1,128}$/;

function sanitizeSemOverrides(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean = {};
  for (const s of [2, 3, 4, 5, 6, 7, 8]) {
    const val = raw[s] ?? raw[String(s)];
    if (val === undefined || val === null || val === '') continue;
    if (typeof val === 'object' && !Array.isArray(val)) {
      const entry = {};
      if (val.original !== undefined && val.original !== '' && Number.isFinite(Number(val.original)) && Number(val.original) >= 0) {
        entry.original = Math.min(500000, Math.round(Number(val.original)));
      }
      if (val.revised !== undefined && val.revised !== '' && Number.isFinite(Number(val.revised)) && Number(val.revised) >= 0) {
        entry.revised = Math.min(500000, Math.round(Number(val.revised)));
      }
      if (Object.keys(entry).length > 0) clean[String(s)] = entry;
    } else {
      const num = Number(val);
      if (Number.isFinite(num) && num >= 0) {
        clean[String(s)] = { original: Math.min(500000, Math.round(num)) };
      }
    }
  }
  return clean;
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

    const customCol = db.collection('fee_refund_custom_fees');

    if (req.method === 'GET') {
      const snap = await customCol.orderBy('updatedAt', 'desc').get();
      const customFeesList = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

      if (req.query?.includePetitioners !== '1') {
        return res.status(200).json({ customFeesList });
      }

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
          const department = String(data.department || data.dept || data.branch || '');
          petitioners.push({
            id: d.id,
            uid: String(data.uid || d.id),
            name: data.fullName || data.name || 'Petitioner',
            email,
            collegeRoll: String(data.collegeRoll || ''),
            universityRoll: String(data.universityRoll || data.rollNo || ''),
            department,
            branchGroup: mapDeptToStreamGroup(department),
            petitionGroup: String(
              data.group || data.phase || data.petitionNumber || data.collectionName || ''
            ),
          });
        }
      }

      petitioners.sort((a, b) => a.name.localeCompare(b.name));
      return res.status(200).json({ customFeesList, petitioners });
    }

    if (req.method === 'POST') {
      const p = req.body?.petitioner;
      const docId = String(p?.uid || p?.id || '').trim();
      if (!docId || !VALID_ID.test(docId)) {
        return res.status(400).json({ error: 'Valid petitioner selection is required.' });
      }

      const waiverPct = Math.max(0, Math.min(100, Number(req.body?.waiverPct) || 0));
      const fromSem = Math.max(2, Math.min(8, Math.round(Number(req.body?.fromSem) || 2)));
      const flatDiscount = Math.max(0, Math.min(100000, Math.round(Number(req.body?.flatDiscount) || 0)));
      const discountScope = ['BOTH', 'ORIGINAL_ONLY', 'REVISED_ONLY'].includes(
        req.body?.discountScope
      )
        ? req.body.discountScope
        : 'BOTH';
      const semOverrides = sanitizeSemOverrides(req.body?.semOverrides);
      const note = String(req.body?.note || '').trim().slice(0, 300);

      if (waiverPct === 0 && flatDiscount === 0 && Object.keys(semOverrides).length === 0) {
        return res.status(400).json({
          error: 'Set a tuition waiver %, flat discount, or at least one custom semester fee override.',
        });
      }

      const updatedBy = userRecord?.email || decoded.email || userRecord?.name || decoded.uid;
      const docData = {
        uid: String(p?.uid || docId),
        petitionerDocId: String(p?.id || docId),
        name: String(p?.name || 'Petitioner').slice(0, 120),
        email: String(p?.email || '').trim().toLowerCase().slice(0, 160),
        collegeRoll: String(p?.collegeRoll || '').slice(0, 64),
        universityRoll: String(p?.universityRoll || '').slice(0, 64),
        department: String(p?.department || '').slice(0, 120),
        branchGroup: String(p?.branchGroup || mapDeptToStreamGroup(p?.department || '')),
        petitionGroup: String(p?.petitionGroup || '').slice(0, 80),
        waiverPct,
        fromSem,
        flatDiscount,
        discountScope,
        semOverrides,
        note,
        updatedBy: String(updatedBy).slice(0, 160),
        updatedAt: new Date().toISOString(),
      };

      await customCol.doc(docId).set(docData, { merge: true });
      return res.status(200).json({ ok: true, entry: { id: docId, ...docData } });
    }

    if (req.method === 'DELETE') {
      const docId = String(req.body?.id || req.body?.uid || req.query?.id || '').trim();
      if (!docId || !VALID_ID.test(docId)) {
        return res.status(400).json({ error: 'Invalid or missing custom fee id.' });
      }
      await customCol.doc(docId).delete();
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Internal server error' });
  }
}

/**
 * Shared role resolution mirroring vakalatnama.co.in resolvePortalUserHierarchyRole().
 */
export function resolveAdminRole(userRecord, decodedToken = null) {
  if (!userRecord && !decodedToken) return 'student';

  const email = String(userRecord?.email || decodedToken?.email || '')
    .toLowerCase()
    .trim();
  const rolls = [
    userRecord?.collegeRoll,
    userRecord?.universityRoll,
    userRecord?.rollNo,
  ]
    .filter(Boolean)
    .map((r) => String(r).toLowerCase().trim());
  const role = String(userRecord?.role || '')
    .toLowerCase()
    .trim();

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

export function isAdminRole(userRecord, decodedToken = null) {
  const r = resolveAdminRole(userRecord, decodedToken);
  return r === 'founder' || r === 'admin';
}

export function isFounderRole(userRecord, decodedToken = null) {
  return resolveAdminRole(userRecord, decodedToken) === 'founder';
}

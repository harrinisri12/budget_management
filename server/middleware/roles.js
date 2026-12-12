export const isHodProfile = (profile) => {
  if (!profile) return false;
  const role = String(profile.role || '').trim().toLowerCase();
  const designation = String(profile.designation || '').trim().toLowerCase();
  return role === 'hod' || designation === 'hod' || designation.includes('department head');
};

export const isAdminProfile = (profile) => {
  if (!profile) return false;
  return String(profile.role || '').trim().toLowerCase() === 'admin' && !isHodProfile(profile);
};

export const isAdminOrHodProfile = (profile) => isAdminProfile(profile) || isHodProfile(profile);

export const requireAdmin = (req, res, next) => {
  if (!isAdminProfile(req.profile)) {
    return res.status(403).json({
      success: false,
      error: 'Forbidden: Admin (Budget Coordinator) access required. HOD portal is read-only.'
    });
  }
  next();
};

export const requireHod = (req, res, next) => {
  if (!isHodProfile(req.profile)) {
    return res.status(403).json({
      success: false,
      error: 'Forbidden: HOD access required.'
    });
  }
  next();
};

export const requireAdminOrHod = (req, res, next) => {
  if (!isAdminOrHodProfile(req.profile)) {
    return res.status(403).json({
      success: false,
      error: 'Forbidden: Admin or HOD access required.'
    });
  }
  next();
};

export const requireFaculty = (req, res, next) => {
  const role = String(req.profile?.role || '').trim().toLowerCase();
  if (!req.profile || (role !== 'faculty' && !isAdminOrHodProfile(req.profile))) {
    return res.status(403).json({
      success: false,
      error: 'Forbidden: Faculty access required.'
    });
  }
  next();
};

// Authentication and access for the warehouse API (Component 4) and the shared
// medicine catalogue. The user's access comes from their organization
// membership (platform/identity.js); profiles.role is no longer read.
//
//   warehouse staff    members of an active warehouse organization: receiving,
//                      moving, picking, dispatch, discrepancies and returns, in
//                      their own warehouse only (see scope.js)
//   warehouse manager  also storage configuration, batch status, label
//                      deactivation, stock corrections, the warehouse's settings
//   catalogue          any member of an active organization, and platform
//                      admins, may read the medicine catalogue; warehouse
//                      managers and the Main Admin may edit it
//   Main Admin         the legacy account list (staff.js)

const { HttpError } = require("./errors");
const { loadUser } = require("../platform/identity");

async function authenticate(req, _res, next) {
  await loadUser(req);
  next();
}

function refuse(user, message = "Your role does not allow this") {
  return new HttpError(403, user && !user.isActive ? user.stateMessage ?? "Your account is inactive" : message);
}

// Warehouse operations: members of the warehouse organization.
function requireWarehouseStaff(req, _res, next) {
  if (!req.user?.isWarehouseStaff) throw refuse(req.user);
  next();
}

// Read-only shared data (medicine catalogue): any account that may use the app.
function requireStaff(req, _res, next) {
  if (!req.user?.isActive) throw refuse(req.user);
  next();
}

// Configuration, stock corrections, batch status: the warehouse's managers.
function requireWarehouseManager(req, _res, next) {
  if (!(req.user?.isWarehouseStaff && req.user.isManager)) throw refuse(req.user, "Only a warehouse manager can do this");
  next();
}

// Shared catalogue changes: warehouse managers and the Main Admin.
function requireCatalogueEditor(req, _res, next) {
  const { user } = req;
  if (!((user?.isWarehouseStaff && user.isManager) || user?.isMainAdmin)) {
    throw refuse(user, "Only a warehouse manager or the Main Admin can change the catalogue");
  }
  next();
}

function requireMainAdmin(req, _res, next) {
  if (!req.user?.isMainAdmin) throw refuse(req.user, "Only the Main Admin can do this");
  next();
}

module.exports = {
  authenticate,
  requireWarehouseStaff,
  requireStaff,
  requireWarehouseManager,
  requireCatalogueEditor,
  requireMainAdmin,
};

// GET /api/pharmacy/context - the signed-in user's role and the pharmacies
// they can work with: pharmacy staff their own; warehouse staff the pharmacies
// their warehouse supplies (no current pharmacy).

const express = require("express");
const { supabase } = require("../store");
const { unwrap } = require("../errors");
const { PHARMACY_SELECT, visiblePharmacyIds } = require("../auth");
const { toPharmacy } = require("../mappers");

const router = express.Router();

router.get("/", async (req, res) => {
  const { user } = req;
  let pharmacies = [];
  const ids = visiblePharmacyIds(req);
  if (ids.length) pharmacies = unwrap(await supabase.from("pharmacies").select(PHARMACY_SELECT).in("id", ids).order("name"));
  const current = user.isPharmacyStaff ? (pharmacies.find((p) => p.id === user.pharmacyId) ?? null) : null;

  const count = async (table, build) => {
    const { count: n, error } = await build(supabase.from(table).select("id", { count: "exact", head: true }));
    if (error) unwrap({ error });
    return n ?? 0;
  };
  const [openAlerts, criticalAlerts, pendingReceipts] = await Promise.all([
    current ? count("pharmacy_alerts", (q) => q.eq("pharmacy_id", current.id).neq("status", "resolved")) : 0,
    current ? count("pharmacy_alerts", (q) => q.eq("pharmacy_id", current.id).eq("status", "open").eq("severity", "critical")) : 0,
    current ? count("shipments", (q) => q.eq("pharmacy_id", current.id).eq("status", "in_transit")) : 0,
  ]);

  res.json({
    counts: { openAlerts, criticalAlerts, pendingReceipts },
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      isActive: user.isActive,
      isAdmin: false,
      // Manager controls are hidden during a read-only Main Admin inspection.
      isManager: user.isManager && !user.readOnly,
      readOnly: user.readOnly,
      organization: user.organization,
      canUsePharmacy: user.isPharmacyStaff,
    },
    pharmacies: pharmacies.map(toPharmacy),
    currentPharmacy: toPharmacy(current),
  });
});

module.exports = router;

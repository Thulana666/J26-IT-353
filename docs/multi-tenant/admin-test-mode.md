# Main Admin test mode

Migration: `supabase/migrations/20261219000000_admin_test_mode.sql`.

The Main Admin (platform owner) can view the platform as a pharmacy or as a
warehouse without signing in to other accounts. The mode menu sits in the top
bar, next to the alerts.

| Mode | What the Main Admin sees |
| --- | --- |
| Platform admin (default) | The platform console. |
| Pharmacy mode | The pharmacy workspace of **PharmaTwin Test Pharmacy**, as its manager. |
| Warehouse mode | The warehouse workspace of **PharmaTwin Test Warehouse**, as its manager, including deliveries (drivers, trucks, devices, trips). |

## Rules

- The test pharmacy and test warehouse are created on first use
  (`organizations.is_test = true`), and the Main Admin becomes their manager.
  The test pharmacy orders from the test warehouse.
- Every action works in these modes, exactly as for a real manager. Each one
  is in the audit log with the Main Admin as the actor. Switching modes is
  audited too (`workspace_mode.changed`).
- Real organizations stay private:
  - A platform administrator can only be a member of a test organization
    (trigger on `organization_memberships`).
  - Test and real organizations cannot order from, ship to or return to each
    other, or be each other's supplier (triggers on `pharmacies`,
    `purchase_orders`, `shipments` and `return_requests`).
  - A test organization cannot become a real one, and a real one cannot become
    a test one.
- Test organizations are left out of the platform totals and of the fleet
  default (`sole_delivery_organization`).
- The mode is stored in `profiles.workspace_mode`. Only `set_workspace_mode()`
  can change it, and it is read only for the Main Admin. In a test mode,
  `user_access()` returns state `active` with the test organization's manager
  membership, and `platformRole` stays `main_admin`. The backend and row level
  security need no other change.
- A yellow banner on every page says when test mode is on.
- To try the Driver Portal, sign up a separate account, add it in Warehouse
  mode on the Staff page as a Warehouse driver, and link it on Cold Chain > Drivers.
- The test warehouse starts with no stock. Receive stock in Warehouse mode
  before you fulfil test orders.

## Tests

`backend/test/platform/test-mode.test.mjs` covers:

- switching modes, and reusing the test organizations;
- that only the Main Admin can switch;
- that the mode cannot be written directly;
- that no real organization's records are visible;
- the trade guards;
- a test order flowing from the test pharmacy to the test warehouse;
- the totals leaving test organizations out.

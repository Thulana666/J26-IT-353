// Plans shown on the home page. Proposed prices: change them here only.
// Amounts are monthly, in Sri Lankan rupees. There is no online payment: a
// plan is arranged once the organization's registration is approved. Staff
// limits are not enforced by the application yet.

export const CURRENCY = "LKR";

export const PLANS = [
  {
    group: "Pharmacy",
    name: "Basic",
    price: 4500,
    features: ["Up to 3 staff", "POS billing and stock", "Expiry alerts"],
  },
  {
    group: "Pharmacy",
    name: "Plus",
    price: 9500,
    features: ["Up to 10 staff", "Everything in Basic", "Demand forecasts and reorder suggestions"],
  },
  {
    group: "Warehouse",
    name: "Basic",
    price: 25000,
    features: ["Up to 15 staff", "Stock by location and expiry", "Pharmacy orders and QR labels"],
  },
  {
    group: "Warehouse",
    name: "Plus",
    price: 45000,
    features: ["Everything in Basic", "Drivers and trucks", "Live temperature tracking"],
  },
];

export const formatPrice = (amount) => `${CURRENCY} ${amount.toLocaleString("en-LK")}`;

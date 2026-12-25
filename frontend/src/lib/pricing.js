// Plans shown on the home page. Proposed prices: change them here only.
// Amounts are monthly, in Sri Lankan rupees. Yearly billing charges
// YEARLY_MONTHS months for twelve. There is no online payment: a plan is
// arranged once the organization's registration is approved. Staff limits
// are not enforced by the application yet.

export const CURRENCY = "LKR";
export const YEARLY_MONTHS = 10;

export const PLAN_GROUPS = {
  pharmacy: {
    label: "Pharmacy",
    plans: [
      {
        name: "Basic",
        description: "For a small pharmacy getting started.",
        monthly: 4500,
        features: ["1 pharmacy, up to 3 staff", "POS billing and receipts", "Stock by batch and expiry", "Receiving and returns", "Low-stock and expiry alerts"],
      },
      {
        name: "Plus",
        description: "For busy pharmacies that want to order smarter.",
        monthly: 9500,
        recommended: true,
        features: [
          "Everything in Basic",
          "Up to 10 staff",
          "Demand forecasts",
          "Reorder suggestions",
          "Health event alerts for your area",
        ],
      },
      {
        name: "Chain",
        description: "For pharmacy groups with several branches.",
        monthly: null,
        features: ["Everything in Plus", "Multiple branches", "Unlimited staff", "Help moving your existing stock data"],
      },
    ],
  },
  warehouse: {
    label: "Warehouse",
    plans: [
      {
        name: "Basic",
        description: "For a warehouse supplying pharmacies.",
        monthly: 25000,
        features: ["1 warehouse, up to 15 staff", "Stock by rack and shelf", "First-expiry-first-out picking", "QR batch labels", "Pharmacy orders and returns"],
      },
      {
        name: "Plus",
        description: "For warehouses that run their own deliveries.",
        monthly: 45000,
        recommended: true,
        features: [
          "Everything in Basic",
          "Drivers, trucks and trips",
          "Driver app for delivery confirmation",
          "5 temperature and GPS sensors",
          "Delay and temperature risk alerts",
        ],
      },
      {
        name: "Network",
        description: "For distributors with several warehouses.",
        monthly: null,
        features: ["Everything in Plus", "Multiple warehouses", "Unlimited staff", "Extra sensors at a lower rate"],
      },
    ],
  },
};

export const formatPrice = (amount) => `${CURRENCY} ${amount.toLocaleString("en-LK")}`;

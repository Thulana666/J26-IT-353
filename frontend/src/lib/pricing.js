// Plans shown on the home page. Proposed prices: change them here only.
// Amounts are monthly, in Sri Lankan rupees, before taxes. There is no online
// payment: a plan is arranged with the PharmaTwin team once the
// organization's registration is approved. Staff and device limits are not
// enforced by the application yet.

export const CURRENCY = "LKR";

export const PLANS = {
  pharmacy: {
    title: "Pharmacies",
    intro: "For a single pharmacy. Staff sign in with their own accounts, which the pharmacy's manager adds and removes.",
    plans: [
      {
        name: "Counter",
        price: 4500,
        summary: "Run the counter and the stock room.",
        features: [
          "1 pharmacy, up to 3 staff accounts",
          "POS billing with FEFO batch suggestions",
          "Inventory by batch, with expiry dates",
          "Receiving deliveries, discrepancy reports and returns",
          "Low-stock and near-expiry alerts",
        ],
      },
      {
        name: "Counter + Forecasts",
        price: 9500,
        summary: "Order the right quantities before you run out.",
        features: [
          "Everything in Counter, up to 10 staff accounts",
          "Demand forecasts per medicine",
          "Reorder recommendations with order quantities",
          "Health and disaster events linked to medicine demand",
          "Live temperature of cold-chain deliveries on their way to you",
        ],
      },
    ],
  },
  warehouse: {
    title: "Warehouses",
    intro: "For a warehouse or distributor supplying pharmacies. The warehouse's manager adds staff and drivers.",
    plans: [
      {
        name: "Warehouse",
        price: 25000,
        summary: "Store, pick and dispatch by expiry.",
        features: [
          "1 warehouse, up to 15 staff accounts",
          "Stock by zone, rack and shelf location",
          "First-expiry-first-out picking for pharmacy orders",
          "QR labels for every batch",
          "Pharmacy orders, dispatch and returns",
        ],
      },
      {
        name: "Warehouse + Deliveries",
        price: 45000,
        summary: "Run your own cold-chain deliveries.",
        features: [
          "Everything in Warehouse",
          "Drivers, trucks and trip allocation",
          "Driver portal for delivery confirmation",
          "Up to 5 temperature, humidity and GPS sensors",
          "Alerts and delay and temperature risk prediction for each trip",
        ],
        extra: "Additional sensor: LKR 1,500 a month",
      },
    ],
  },
};

export const formatPrice = (amount) => `${CURRENCY} ${amount.toLocaleString("en-LK")}`;

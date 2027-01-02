// Reference mapping from an event (disease or hazard) to medicine categories
// whose demand it may affect. Hand-written, rule-based starting point: it is
// not learned from data, holds no quantities, and should be checked by a
// pharmacist before it guides purchasing. Rows in event_medicine_impacts
// replace it on the page as soon as they exist for an event.
//
// direction: increase | no_change | decrease

const up = (category, why) => ({ category, direction: "increase", why });
const same = (category, why) => ({ category, direction: "no_change", why });

const FEVER = up("Antipyretics and analgesics", "Paracetamol for fever and pain");
const ORS = up("Oral rehydration salts", "Fluid loss from diarrhoea or fever");
const IV = up("IV fluids", "Hospital care of patients who need fluids");
const WOUND = up("Wound care and antiseptics", "Cuts and injuries during the event and clean-up");
const CHRONIC = same("Long-term medicines", "Same use overall, but displaced patients need lost supplies replaced");

const FLOOD = [
  ORS,
  up("Antibiotics", "Water-borne infections and leptospirosis after flooding"),
  up("Skin antifungals and antiseptics", "Skin infections from standing water"),
  FEVER,
  CHRONIC,
];
const INJURY = [WOUND, FEVER, up("Tetanus vaccine", "Contaminated wounds"), ORS, CHRONIC];
const ENTERIC = [ORS, IV, up("Antibiotics", "Confirmed bacterial cases only"), FEVER];
const RESPIRATORY = [
  FEVER,
  up("Cough and cold medicines", "Relief of respiratory symptoms"),
  same("Antibiotics", "Only needed for bacterial complications"),
];

const MAP = {
  dengue: [
    FEVER,
    ORS,
    up("IV fluids", "Hospital care of dengue with warning signs"),
    same("NSAIDs and aspirin", "Avoided in dengue because of bleeding risk; not a substitute for paracetamol"),
  ],
  chikungunya: [FEVER, ORS],
  leptospirosis: [up("Antibiotics", "Doxycycline and penicillins are the usual treatment"), IV, FEVER],
  malaria: [up("Antimalarials", "Treatment of confirmed cases"), FEVER],
  cholera: ENTERIC,
  typhoid: ENTERIC,
  "diarrhoeal disease": ENTERIC,
  "food poisoning": ENTERIC,
  influenza: [FEVER, up("Antivirals", "Oseltamivir for severe or high-risk patients"), ...RESPIRATORY.slice(1)],
  "covid-19": RESPIRATORY,
  measles: [up("Measles vaccine", "Outbreak response immunisation"), up("Vitamin A", "Supportive care of cases"), FEVER],
  flood: FLOOD,
  "heavy rain / monsoon": FLOOD,
  landslide: INJURY,
  "cyclone / storm": INJURY,
  drought: [ORS, up("IV fluids", "Severe dehydration")],
  heatwave: [ORS, up("IV fluids", "Heat stroke and severe dehydration")],
};

// Short names for lists; the full category stays in the details.
const SHORT = {
  "Antipyretics and analgesics": "Paracetamol",
  "Oral rehydration salts": "ORS",
  "Wound care and antiseptics": "Wound care",
  "Skin antifungals and antiseptics": "Skin antifungals",
  "Cough and cold medicines": "Cough and cold",
};
export const shortName = (category) => SHORT[category] ?? category;

export function referenceImpacts(subject) {
  return MAP[subject] ?? [];
}

// What a hazard can mean for moving stock: general advice, not a detected disruption.
const DELIVERY = {
  flood: "Flooded roads can delay deliveries to the affected districts.",
  "heavy rain / monsoon": "Heavy rain can slow deliveries to the affected districts.",
  landslide: "Hill-country roads can close without notice. Plan another route.",
  "cyclone / storm": "Roads and power can fail. Check routes and cold storage backup power.",
};
export const deliveryNote = (subject) => DELIVERY[subject] ?? null;

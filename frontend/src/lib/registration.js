// Sign-up forms: one schema per organization type, plus a staff account that
// joins an existing organization. Used by the form (client) and checked again
// by the server action before anything is created. The database checks the
// same limits (organizations table constraints).

import { z } from "zod";

export const MIN_PASSWORD_LENGTH = 8;

const required = (label, max) =>
  z
    .string()
    .trim()
    .min(1, `Enter the ${label}.`)
    .max(max, `Keep the ${label} under ${max} characters.`);

const optional = (label, max) =>
  z
    .string()
    .trim()
    .max(max, `Keep the ${label} under ${max} characters.`)
    .optional()
    .or(z.literal(""));

const account = {
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
  password: z
    .string()
    .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters.`)
    .max(72, "Use at most 72 characters."),
  confirmPassword: z.string(),
};

const passwordsMatch = (schema) =>
  schema.refine((values) => values.password === values.confirmPassword, {
    message: "The passwords do not match.",
    path: ["confirmPassword"],
  });

const organization = (nameLabel, registrationLabel) => ({
  name: required(nameLabel, 160).min(2, `Enter the ${nameLabel}.`),
  ...(registrationLabel && { registrationNumber: optional(registrationLabel, 100) }),
  contactPerson: required("contact person's name", 160),
  phone: required("phone number", 40).regex(/^[+\d][\d\s()-]{5,}$/, "Enter a valid phone number."),
  address: required("address", 500),
  ...account,
});

export const REGISTRATION_TYPES = {
  pharmacy: {
    title: "Pharmacy",
    description: "Sell and dispense medicines, order stock from a warehouse and track demand.",
    nameLabel: "Pharmacy name",
    registrationLabel: "Pharmacy licence number",
    schema: passwordsMatch(z.object(organization("pharmacy name", "licence number"))),
  },
  warehouse: {
    title: "Warehouse",
    description: "Store and dispatch medicines to pharmacies, with FEFO and QR tracking.",
    nameLabel: "Warehouse name",
    registrationLabel: "Business registration number",
    schema: passwordsMatch(z.object(organization("warehouse name", "registration number"))),
  },
  delivery: {
    title: "Delivery organization",
    description: "Carry shipments from warehouses to pharmacies with cold-chain monitoring.",
    nameLabel: "Organization or service name",
    registrationLabel: null,
    schema: passwordsMatch(z.object(organization("organization name", null))),
  },
};

// A staff member who joins an organization that is already registered; its
// manager adds the account afterwards.
export const joinSchema = passwordsMatch(
  z.object({
    fullName: required("full name", 160),
    ...account,
  })
);

export const emptyValues = (type) =>
  type === "join"
    ? { fullName: "", email: "", password: "", confirmPassword: "" }
    : {
        name: "",
        ...(REGISTRATION_TYPES[type].registrationLabel && { registrationNumber: "" }),
        contactPerson: "",
        phone: "",
        address: "",
        email: "",
        password: "",
        confirmPassword: "",
      };

import { ErrorState } from "@/components/app/states";

// Shown when a warehouse page cannot load its data from the backend.
export function LoadError({ title = "Warehouse data could not be loaded", message }) {
  return <ErrorState title={title} message={message} />;
}

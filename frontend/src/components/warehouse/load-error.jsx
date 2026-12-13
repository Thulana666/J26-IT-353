import { BadgeAlertIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import styles from "./warehouse.module.css";

// Shown when a warehouse page cannot load its data from the backend.
export function LoadError({ title = "Warehouse data could not be loaded", message }) {
  return (
    <Alert variant="destructive">
      <BadgeAlertIcon size={16} aria-hidden="true" className={styles.alertIcon} />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

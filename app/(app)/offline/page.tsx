import { OfflineShell } from "@/components/OfflineShell";

/**
 * Saved on the phone by the service worker and served for any address when
 * there is no connection. Public (see middleware.ts), so it must never
 * contain household data.
 */
export default function OfflinePage() {
  return <OfflineShell />;
}

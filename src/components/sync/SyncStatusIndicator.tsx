import { CloudOff } from 'lucide-react';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';

/**
 * Honest offline notice: rendered only while the browser is actually
 * offline.
 *
 * The previous "SyncStatusIndicator" claimed syncing / pending-changes
 * states, but the app has no offline write queue — those states were
 * purely cosmetic, so the fake sync UI was removed in the UX/performance
 * pass. `useOnlineStatus` remains the single source of truth for
 * connectivity.
 */
export function OfflineBanner() {
  const { isOnline } = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 bg-destructive/10 text-destructive text-xs md:text-sm py-1.5 px-4 border-b border-destructive/20"
    >
      <CloudOff className="w-3.5 h-3.5 shrink-0" />
      <span>You&apos;re offline. Some actions may fail until your connection returns.</span>
    </div>
  );
}
/**
 * "Dec 10, 3:42 PM (2 h ago)" for a feed query's last run, or "Never run".
 */
export function formatLastRun(iso: string | null, now: Date = new Date()): string {
  if (!iso) return 'Never run';
  const then = new Date(iso);
  const when = then.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${when} (${ago(now.getTime() - then.getTime())})`;
}

function ago(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}

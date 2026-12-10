/**
 * Shown when the live database is missing a migration the page needs:
 * names the error and the command that fixes it.
 */
export function SchemaBehindNotice({ message }: { message: string }) {
  return (
    <div className="mt-6 rounded-md border border-yellow-700/40 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-300">
      <p className="font-medium">Your database is missing a migration this page needs.</p>
      <p className="mt-1 break-words text-yellow-300/80">{message}</p>
      <p className="mt-2 text-yellow-300/90">
        Run <code>npm run db:push</code> (then <code>npm run db:types</code>) and restart{' '}
        <code>npm run dev</code>.
      </p>
    </div>
  );
}

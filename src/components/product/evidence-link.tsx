import Link from 'next/link';

/** "source title" (linked to the source page) or the evidence page's host. */
export function EvidenceLink({
  sourceId,
  sourceTitle,
  url,
  quote,
}: {
  sourceId: string | null;
  sourceTitle: string | null;
  url: string | null;
  quote: string | null;
}) {
  if (sourceId) {
    return (
      <Link href={`/source/${sourceId}`} title={quote ?? undefined} className="hover:text-accent hover:underline">
        {sourceTitle || 'source'}
      </Link>
    );
  }
  if (url) {
    let host = 'link';
    try {
      host = new URL(url).hostname.replace(/^www\./, '');
    } catch {
      // keep "link"
    }
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" title={quote ?? undefined} className="hover:text-accent hover:underline">
        {host} ↗
      </a>
    );
  }
  return <span>added by hand</span>;
}

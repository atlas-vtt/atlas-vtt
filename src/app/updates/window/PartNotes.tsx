import React, { useState } from 'react';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import type { ReleaseNote } from '../../changelog/types';
import { t } from '../../i18n';
import { ATLAS_CHANGELOG_URL } from '../../support/communityLinks';
import { NoteMarkdown } from '../notes/NoteMarkdown';
import type { FetchedState } from '../notes/fetchedNotes';
import { shownNotes } from '../parts/shownNotes';
import { ATLAS_ID, type UpdatePart } from '../parts/updateParts';
import { releasePageUrl } from '../publishedVersion';
import { formatDate } from './partText';

function Release({ note }: { note: ReleaseNote }): React.JSX.Element {
  return <article className="atlas-updates__release">
    <p className="atlas-updates__release-meta">
      <span className="atlas-updates__release-version">{note.version}</span>
      {note.title && <span>{note.title}</span>}
      {note.date && <time dateTime={note.date}>{formatDate(note.date)}</time>}
    </p>
    <NoteMarkdown markdown={note.markdown} />
  </article>;
}

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }): React.JSX.Element {
  return <a className="atlas-updates__link" href={href} target="_blank" rel="noopener noreferrer">{children}<ArrowUpRight aria-hidden="true" /></a>;
}

/** What a waiting release's notes come to: being read, read, or a link to read them on GitHub. */
function Waiting({ part, fetched }: { part: UpdatePart; fetched: FetchedState | undefined }): React.JSX.Element {
  if (!fetched || fetched.state === 'loading') return <p className="atlas-updates__quiet" role="status">{t('changelog.loading')}</p>;
  if (fetched.state === 'ready' && fetched.notes.length > 0) return <>{fetched.notes.map((note) => <Release key={note.version} note={note} />)}</>;
  return <p className="atlas-updates__quiet">
    {t('changelog.unreadable')}{' '}
    <ExternalLink href={releasePageUrl(part.repository, part.published ?? part.installed)}>{t('changelog.readOnGitHub')}</ExternalLink>
  </p>;
}

/** A part's notes: those its status asks for, then "Earlier versions" with the rest it brings and a link to all. */
export function PartNotes({ part, fetched }: { part: UpdatePart; fetched: FetchedState | undefined }): React.JSX.Element {
  const [earlierOpen, setEarlierOpen] = useState(false);
  const notes = shownNotes(part, fetched?.state === 'ready' ? fetched.notes : null);
  const everything = part.id === ATLAS_ID
    ? <ExternalLink href={ATLAS_CHANGELOG_URL}>{t('changelog.allOnWebsite')}</ExternalLink>
    : <ExternalLink href={`https://github.com/${part.repository}/releases`}>{t('changelog.allOnGitHub')}</ExternalLink>;
  return <div className="atlas-updates__notes">
    {part.status === 'waiting'
      ? <Waiting part={part} fetched={fetched} />
      : notes.main.length > 0
        ? notes.main.map((note) => <Release key={note.version} note={note} />)
        : <p className="atlas-updates__quiet">{t('changelog.noNotes')}</p>}
    {notes.earlier.length > 0 && <button type="button" className="atlas-updates__earlier" aria-expanded={earlierOpen}
      onClick={() => setEarlierOpen(!earlierOpen)}>
      {t('changelog.earlier')}<ChevronDown aria-hidden="true" />
    </button>}
    {earlierOpen && notes.earlier.map((note) => <Release key={note.version} note={note} />)}
    {(earlierOpen || notes.earlier.length === 0) && <p className="atlas-updates__all">{everything}</p>}
  </div>;
}

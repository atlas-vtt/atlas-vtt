import type { PostEntry } from '../protocol/index.ts';
import { memo, useState, type ReactElement, type ReactNode } from 'react';
import { AuthorDisc } from './AuthorDisc.tsx';
import { classes } from './classes.ts';
import { reactionsFor, shownName } from './logAuthors.ts';
import type { ThreadStat } from './logThreads.ts';
import type { RowApi, RowFlags } from './panelTypes.ts';
import { isLongPost, plainPost } from './postText.ts';
import { ReactionChips } from './ReactionChips.tsx';
import { RowShell } from './RowShell.tsx';
import { ThreadPill } from './ThreadPill.tsx';

export interface PostRowProps extends Omit<RowFlags, 'editing'> {
  readonly entry: PostEntry;
  /** Draws the post's Markdown as the host sets text; without it, plain lines. */
  readonly text: ((text: string) => ReactNode) | undefined;
  readonly time: string;
  readonly thread: ThreadStat | null;
  readonly api: RowApi;
}

/** An ability, a spell or an item a player posted: its name, the line about it and its text, a long one folded to its first lines until it is opened. */
export const PostRow = memo(function PostRow({ entry, text, time, thread, api, ...flags }: PostRowProps): ReactElement {
  const [open, setOpen] = useState(false);
  const reactions = reactionsFor(entry, api.self);
  const own = entry.who === api.self;
  const long = isLongPost(entry.body);
  return (
    <RowShell id={entry.id} className="atlas-online-log__row--shown atlas-online-log__row--post" reactions={reactions} canEdit={false} canDelete={own || api.moderator} api={api} editing={false} {...flags}>
      <div className="atlas-online-log__message">
        <AuthorDisc who={entry.who} name={entry.name} size="row" />
        <div className="atlas-online-log__content">
          <div className="atlas-online-log__byline">
            <span className="atlas-online-log__name">{shownName(entry.who, entry.name, api.self)}</span>
            <span className="atlas-online-log__time">{time}</span>
          </div>
          <div className="atlas-online-log__post">
            <span className="atlas-online-log__post-title">{entry.title}</span>
            {entry.meta !== undefined && <span className="atlas-online-log__post-meta">{entry.meta}</span>}
            {entry.body !== '' && (
              <div className={classes('atlas-online-log__post-text', long && !open && 'is-folded')}>{text === undefined ? plainPost(entry.body) : text(entry.body)}</div>
            )}
            {long && (
              <button type="button" className="atlas-online-log__post-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show all'}</button>
            )}
          </div>
          <ReactionChips id={entry.id} reactions={reactions} api={api} />
          <ThreadPill stat={thread} onOpen={() => api.openThread(entry.id)} />
        </div>
      </div>
    </RowShell>
  );
});

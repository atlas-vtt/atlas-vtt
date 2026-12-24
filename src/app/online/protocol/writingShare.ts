/** Whom a player shares a note or pin of their own with besides themselves: the GM, or everyone at the table. None is shared with nobody. */
export const WRITING_SHARES = ['gm', 'all'] as const;
export type WritingShare = (typeof WRITING_SHARES)[number];

export const isWritingShare = (value: unknown): value is WritingShare => (WRITING_SHARES as readonly unknown[]).includes(value);

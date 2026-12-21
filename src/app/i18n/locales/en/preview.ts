import type { Message } from '../../types';

export const preview = {
  'preview.loading': 'Loading…',
  'preview.show': 'Preview',
  'preview.pin': 'Pin window',
  'preview.unpin': 'Unpin window',
  'preview.pinPage': 'Pin page',
  'preview.unpinPage': 'Unpin page',
  'preview.stashKey': 'Stash ({key})',
  'preview.openFile': 'Open file',
  'preview.showWholeNote': 'Show whole note',
  'preview.showSection': 'Show section only',
  'preview.close': 'Close window',
  'preview.openInBook': 'Open in book',
  'preview.pageLoading': 'Loading page',
  'preview.pageUnavailable': 'This page can’t be shown',
  'preview.notFound': 'Error: File not found',
  'preview.openLinkFailed': 'Could not open the linked note',
} as const satisfies Record<string, Message>;

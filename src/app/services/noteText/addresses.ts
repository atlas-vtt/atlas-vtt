import { markdownLinkAt } from '../markdownLink';

/** An address out on the web, which names nothing of the vault. */
export const WEB_ADDRESS = /^(?:https?|mailto):/i;
/** An address of any kind but a path (`obsidian://…`, `file:///…`). */
export const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const FILE_ENDING = /\.(?:md|canvas|base|pdf|png|jpe?g|gif|webp|svg|avif|bmp|mp3|wav|ogg|m4a|flac|opus|mp4|webm|mkv|mov|ogv|json|atlasmap|txt|csv|html?|docx?|xlsx?|zip)$/i;

export const namesFile = (address: string): boolean => FILE_ENDING.test(address);
/** Whether an address names a place in the vault or on this computer: a folder with what is in it, or a file. */
export const namesPlace = (address: string): boolean => address.includes('/') || namesFile(address);

/** A file's name without its folders and its ending. */
export const plainName = (path: string): string => (path.split('/').pop() ?? '').replace(FILE_ENDING, '');

export function decodedAddress(address: string): string {
  try {
    return decodeURIComponent(address);
  } catch {
    return address;
  }
}

/** The longest address that is read as one, in characters. */
const MAX_ADDRESS = 2048;

/** The address that begins with the bracket at `at` and ends within its paragraph, with where it ends; a null address for one that cannot be read, which is no link but may still hold a path. Null where none stands there. */
export function addressAt(text: string, at: number): { readonly address: string | null; readonly end: number } | null {
  if (text[at] !== '(') return null;
  const [paragraph = ''] = text.slice(at, at + MAX_ADDRESS).split(/\n[ \t>]*\n/, 1);
  const link = markdownLinkAt(`[]${paragraph.replaceAll('\n', ' ')}`, 0);
  if (link !== null) return { address: link.address, end: at + link.end - 2 };
  const close = paragraph.indexOf(')');
  return close < 0 ? null : { address: null, end: at + close + 1 };
}

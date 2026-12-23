import type { App } from 'obsidian';
import type { EditTokenInput, TokenPreview, TokenPreviewPatch } from '../packages/components/asset-manager/token-creator/types';
import { ringSwitch } from '../ringPanel/ringPanelModel';
import { dropHeld, holdPicture } from '../ringPanel/heldPictures';
import { isRecord } from '../utils/guards';
import { apiError } from './apiError';
import { nonEmpty, readArt, readTags } from './apiLibraryShared';
import { lookSummary, lookWithInput, readLookInput, storedPictures } from './apiLooks';
import type { PictureSource } from './apiPictures';
import type { TokenEdit } from './apiTokenEditorTypes';
import { CARD_LIMITS } from './apiTokenEditorTypes';

const SET = 'TokenEdit.set';

/** What a creator lends the edits of its cards. */
export interface CardHost {
  readonly app: App;
  /** The card as it is now; undefined once it went. */
  card(id: string): TokenPreview | undefined;
  update(id: string, patch: TokenPreviewPatch): void;
  /** Gives the card new art in place, as a drop on it would, keeping everything else of it. */
  replaceArt(id: string, file: File): void;
  /** Registers a tag in the creator's collection, as its tag field does; the name it has there. */
  createTag(name: string): Promise<string>;
  /** The library token Edit token is open for; null in Create tokens. */
  readonly editToken: EditTokenInput | null;
}

interface OpenEdit {
  readonly host: CardHost;
  readonly controller: AbortController;
  readonly settle: (id: string | null) => void;
}

/** The edits plugins hold, by the card they edit. */
const open = new Map<string, Set<OpenEdit>>();

function end(cardId: string, id: string | null): void {
  for (const edit of open.get(cardId) ?? []) {
    edit.settle(id);
    edit.controller.abort();
  }
  open.delete(cardId);
}

/** The card `cardId` was saved as the library token `tokenId`: its edits learn the id and end. */
export const cardSaved = (cardId: string, tokenId: string): void => end(cardId, tokenId);

/** Ends the edits `host` lent of every card `live` does not name: removed, discarded, or the creator closed. */
export function cardsGone(host: CardHost, live: ReadonlySet<string>): void {
  for (const [cardId, edits] of [...open]) {
    if (live.has(cardId) || ![...edits].some((edit) => edit.host === host)) continue;
    end(cardId, null);
  }
}

/** Holds a plugin's picture until its card is saved; the address a look names it by. */
export const holdPluginPicture = (source: Extract<PictureSource, { data: ArrayBuffer }>): string =>
  holdPicture(new File([source.data], `picture.${source.extension}`, { type: source.mime }), true);

const isWebm = (data: ArrayBuffer): boolean => {
  const bytes = new Uint8Array(data, 0, Math.min(4, data.byteLength));
  return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
};

/** New art for a card: an image Atlas reads, or a WebM; throws for anything else. */
export function readCardArt(call: string, value: unknown, name: string): File {
  if (value instanceof ArrayBuffer && value.byteLength > CARD_LIMITS.artBytes) throw apiError(call, `art has more than ${CARD_LIMITS.artBytes} bytes.`);
  if (value instanceof ArrayBuffer && isWebm(value)) return new File([value.slice(0)], `${name}.webm`, { type: 'video/webm' });
  return readArt(call, value, name);
}

const MIME: Readonly<Record<string, string>> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp', webm: 'video/webm', mp4: 'video/mp4' };

/** The picture a card was made from: its upload, else the edited token's whole art, else its stored picture. */
async function cardArt(host: CardHost, card: TokenPreview): Promise<{ data: ArrayBuffer; mime: string } | null> {
  if (card.file) return { data: await card.file.arrayBuffer(), mime: card.file.type };
  const path = card.storedArt?.art.picture ?? host.editToken?.imagePath;
  const file = path ? host.app.vault.getFileByPath(path) : null;
  return file ? { data: await host.app.vault.readBinary(file), mime: MIME[file.extension.toLowerCase()] ?? 'application/octet-stream' } : null;
}

/**
 * A plugin's edit of the card `cardId`: it reads the card as it is when asked, and a change shows on the card at once,
 * its pictures held in memory (`holdPluginPicture`) until the GM saves. Once the card or its creator goes, or Atlas
 * unloads (`stop`), `set` does nothing.
 */
export function cardEdit(host: CardHost, cardId: string, stop: AbortSignal): TokenEdit {
  const controller = new AbortController();
  let settle: (id: string | null) => void = () => undefined;
  const saved = new Promise<string | null>((resolve) => { settle = resolve; });
  const entry: OpenEdit = { host, controller, settle: (id) => settle(id) };
  let edits = open.get(cardId);
  if (!edits) open.set(cardId, (edits = new Set()));
  edits.add(entry);
  const close = (): void => {
    entry.settle(null);
    controller.abort();
  };
  if (stop.aborted || !host.card(cardId)) close();
  else stop.addEventListener('abort', close, { once: true });
  const { signal } = controller;
  const last = host.card(cardId);
  const set = async (change: unknown): Promise<void> => {
    if (!isRecord(change)) throw apiError(SET, 'the change is no object.');
    if (change.look !== undefined && !isRecord(change.look)) throw apiError(SET, 'look is no object.');
    const name = change.name === undefined ? undefined : nonEmpty(change.name);
    if (name === null) throw apiError(SET, 'name is empty.');
    // The card's zoom and drag place the art: a look's art is left out.
    const { art: _art, ...lookValue } = change.look ?? {};
    const read = change.look === undefined ? undefined : readLookInput(host.app, SET, lookValue);
    const art = change.art === undefined ? undefined : readCardArt(SET, change.art, name ?? host.card(cardId)?.name ?? 'token');
    const tags = readTags(SET, change.tags);
    if (signal.aborted) return;
    const named = tags && await Promise.all(tags.filter((tag) => tag.trim()).map((tag) => host.createTag(tag.trim())));
    const staged: string[] = [];
    const stage = async (source: PictureSource): Promise<string> => {
      if (source.kind === 'path') return source.path;
      const path = holdPluginPicture(source);
      staged.push(path);
      return path;
    };
    const path = read && await storedPictures(read, stage);
    const card = host.card(cardId);
    if (signal.aborted || !card) {
      dropHeld(staged);
      return;
    }
    const look = read && path ? lookWithInput(card.look, read, path) : card.look;
    const patch: TokenPreviewPatch = {
      ...(read && { look, ...(read.ring !== undefined && { showRing: ringSwitch(look, card.showRing) }) }),
      ...(name !== undefined && { name }), ...(named && { tags: [...new Set(named)] }),
    };
    if (Object.keys(patch).length > 0) host.update(cardId, patch);
    if (art) host.replaceArt(cardId, art);
  };
  const now = (): TokenPreview | undefined => host.card(cardId) ?? last;
  return Object.freeze({
    id: host.editToken?.id ?? null,
    get name() { return now()?.name ?? ''; },
    get size() { return now()?.size ?? 1; },
    get look() { return lookSummary(now()?.look); },
    art: async () => {
      const card = now();
      return card ? cardArt(host, card) : null;
    },
    set,
    saved,
    signal,
  });
}

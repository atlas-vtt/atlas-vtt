import { getLocale, t, type MessageKey } from '../../../../../i18n';
import type { DownloadManager } from '../../../../../downloads/DownloadManager';
import { isActive, type DownloadJob } from '../../../../../downloads/downloadTypes';
import { musicPackHoldings, MUSIC_COLLECTIONS, type MusicCollection, type MusicCollectionId, type MusicPackSummary, type PackHolding } from '../../../../../soundLibrary/musicPacks';
import type { SoundLibrary } from '../../../../../soundLibrary/SoundLibrary';
import { megabytes, musicJobOf } from './packDownloads';

/** Where a pack stands: all its tracks there, on its way, some of its tracks there, or none. */
export type PackStatus =
  | { kind: 'there' }
  | { kind: 'active'; job: DownloadJob }
  | { kind: 'partial'; have: PackHolding }
  | { kind: 'missing' };

export interface PackOffer {
  collection: MusicCollection;
  pack: MusicPackSummary;
  status: PackStatus;
}

/** What one action over several packs offers. */
export interface WholeOffer {
  /** What the action queues: every pack neither there nor on its way. */
  queue: readonly PackOffer[];
  /** Every pack is there. */
  complete: boolean;
  /** Some of the set is there or on its way, so the action fetches the rest. */
  rest: boolean;
  /** What the action's tagline and size speak of: what it queues, else what is on its way, else the whole set. */
  counted: readonly PackOffer[];
}

export interface CollectionOffer {
  collection: MusicCollection;
  packs: readonly PackOffer[];
  whole: WholeOffer;
}

export interface MusicOffer {
  /** Every composer's packs at once. */
  all: WholeOffer;
  /** In the catalogue's order. */
  collections: readonly CollectionOffer[];
}

function statusOf(manager: DownloadManager, collection: MusicCollection, pack: MusicPackSummary, have: PackHolding | undefined): PackStatus {
  const job = manager.job(musicJobOf(collection, pack));
  if (job && isActive(job)) return { kind: 'active', job };
  if (!have || have.tracks === 0) return { kind: 'missing' };
  return have.tracks >= pack.tracks ? { kind: 'there' } : { kind: 'partial', have };
}

function wholeOf(packs: readonly PackOffer[]): WholeOffer {
  const queue = packs.filter(({ status }) => status.kind === 'missing' || status.kind === 'partial');
  const notThere = packs.filter(({ status }) => status.kind !== 'there');
  const counted = queue.length > 0 ? queue : notThere.length > 0 ? notThere : packs;
  return { queue, complete: notThere.length === 0, rest: counted.length < packs.length, counted };
}

/** Every composer's packs and where each stands, read from the music root and the downloads; a root not read whole yet counts as empty. */
export function musicOffer(library: SoundLibrary, manager: DownloadManager): MusicOffer {
  const collections = MUSIC_COLLECTIONS.map((collection): CollectionOffer => {
    const holdings = musicPackHoldings(library, collection);
    const packs = collection.packs.map((pack) => ({ collection, pack, status: statusOf(manager, collection, pack, holdings?.get(pack.id)) }));
    return { collection, packs, whole: wholeOf(packs) };
  });
  return { all: wholeOf(collections.flatMap((each) => each.packs)), collections };
}

/** What fetching a pack brings: all of it, or what is missing of one partly there. */
function restOf({ pack, status }: PackOffer): { tracks: number; bytes: number; seconds: number } {
  if (status.kind !== 'partial') return pack;
  const bytes = Math.max(0, pack.bytes - status.have.bytes);
  // The tracks are Opus at one bitrate, so the bytes missing are as good a share of the playing time as any.
  return { tracks: Math.max(0, pack.tracks - status.have.tracks), bytes, seconds: pack.seconds * (bytes / pack.bytes) };
}

const sum = (packs: readonly PackOffer[], of: 'tracks' | 'bytes' | 'seconds'): number => packs.reduce((total, offer) => total + restOf(offer)[of], 0);

/** Tracks and size, in gigabytes once a set reaches one; a pack partly there counts only what it lacks. */
export function packSize(packs: readonly PackOffer[]): string {
  const tracks = sum(packs, 'tracks');
  const bytes = sum(packs, 'bytes');
  if (bytes < 1_000_000_000) return t('audio.library.musicPackDetail', { count: tracks, size: megabytes(bytes) });
  const size = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }).format(bytes / 1_000_000_000);
  return t('audio.library.musicPackDetailGb', { count: tracks, size });
}

type Genre = 'fantasy' | 'fantasySciFi';

const GENRE: Record<MusicCollectionId, Genre> = { vindsvept: 'fantasy', 'scott-buckley': 'fantasySciFi' };

const PLAYING_TIME: Record<Genre, { hours: MessageKey; minutes: MessageKey }> = {
  fantasy: { hours: 'audio.library.musicPacksHours', minutes: 'audio.library.musicPacksMinutes' },
  fantasySciFi: { hours: 'audio.library.musicPacksHoursSciFi', minutes: 'audio.library.musicPacksMinutesSciFi' },
};

/** What a set of packs offers, named by the widest kind of music in it, in whole hours from one hour on, else in minutes. */
export function playingTime(packs: readonly PackOffer[]): string {
  const seconds = sum(packs, 'seconds');
  const keys = PLAYING_TIME[packs.some(({ collection }) => GENRE[collection.id] === 'fantasySciFi') ? 'fantasySciFi' : 'fantasy'];
  const hours = Math.round(seconds / 3600);
  return hours >= 1 ? t(keys.hours, { count: hours }) : t(keys.minutes, { count: Math.max(1, Math.round(seconds / 60)) });
}

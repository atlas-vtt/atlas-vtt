/*
 * The subpath is read as URL parameters, as PDF++ reads it (`subpathToParams`, `parsePDFSubpath` in src/utils/index.ts),
 * MIT License, Copyright (c) 2023 Ryota Ushio; see THIRD_PARTY_NOTICES.md.
 */
import type { UserRect } from './readerGeometry';
import { HIGHLIGHT_COLORS, type BookPlace, type HighlightColor } from './readerTypes';

/**
 * Links into a book, in the form Obsidian's own PDF view and PDF++ read: `page=N` for a page, and for a highlight
 * `page=N&offset=,T,&rect=L,B,R,T&color=c`, with the box in PDF user space. Obsidian reads `offset=,T,` as FitBH at
 * height T and passes over the parameters it does not know. Pure.
 */

/** The subpath of a link to a page, zero-based, without its `#`. */
export function pageSubpath(page: number): string {
  return `page=${page + 1}`;
}

/** The subpath of a link to a box on `page`, zero-based, in PDF user space, and the colour of the highlight it is; without its `#`. */
export function highlightSubpath(page: number, rect: UserRect, color: HighlightColor | null): string {
  return `page=${page + 1}&offset=,${rect[3]},&rect=${rect.join(',')}${color ? `&color=${color}` : ''}`;
}

function numbers(value: string | null): (number | null)[] {
  return value === null ? [] : value.split(',').map((part) => (part.trim() === '' || !Number.isFinite(Number(part)) ? null : Number(part)));
}

function rectOf(value: string | null): UserRect | null {
  const [left, bottom, right, top, ...rest] = numbers(value);
  if (left == null || bottom == null || right == null || top == null || rest.length > 0) return null;
  return [Math.min(left, right), Math.min(bottom, top), Math.max(left, right), Math.max(bottom, top)];
}

/** The place a link's subpath names (with or without its `#`); `null` where it names no page. */
export function parseBookSubpath(subpath: string): BookPlace | null {
  const params = new URLSearchParams(subpath.startsWith('#') ? subpath.slice(1) : subpath);
  const page = Number(params.get('page'));
  if (!Number.isInteger(page) || page < 1) return null;
  const rect = rectOf(params.get('rect'));
  const top = numbers(params.get('offset'))[1] ?? rect?.[3] ?? null;
  const color = HIGHLIGHT_COLORS.find((each) => each === params.get('color')) ?? null;
  return { page: page - 1, top, rect, color };
}

import type React from 'react';
import { useLayoutEffect, useState } from 'react';

/** A change of the room by fewer pixels keeps the pages as they are until the room has settled. */
const ROOM_STEP = 8;
/** How long the spread's size stays before its pages are rendered again at it. */
const SETTLE_MS = 200;

export interface Room {
  readonly width: number;
  readonly height: number;
}

/** A room as measured last, and the window it was measured in: a book moved into a window of its own has another room. */
interface KnownRoom extends Room {
  readonly in: Document;
}

/** Last non-zero spread viewport per document and tab, so switching tabs mounts at full size without a synchronous forced layout. */
const rememberedRooms = new WeakMap<object, Map<string, KnownRoom>>();

function readRememberedRoom(document: object, key: string): KnownRoom | null {
  return rememberedRooms.get(document)?.get(key) ?? null;
}

function writeRememberedRoom(document: object, key: string, room: KnownRoom): void {
  if (room.width <= 0 || room.height <= 0) return;
  let byKey = rememberedRooms.get(document);
  if (!byKey) {
    byKey = new Map();
    rememberedRooms.set(document, byKey);
  }
  byKey.set(key, room);
}

/**
 * The room the spread has, followed as the tab is resized: in steps while it changes, and to the pixel once it has
 * settled, so pages that fill a panel of their shape (book only) fill it to the edge.
 */
export function useSpreadRoom(element: React.RefObject<HTMLDivElement | null>, document: object, roomKey: string): Room {
  const [room, setRoom] = useState<Room>(() => readRememberedRoom(document, roomKey) ?? { width: 0, height: 0 });
  useLayoutEffect(() => {
    const target = element.current;
    const win = target?.ownerDocument.defaultView;
    if (!target || !win) return undefined;
    const hasObserver = typeof win.ResizeObserver === 'function';
    const known = readRememberedRoom(document, roomKey);
    if (!known || known.in !== target.ownerDocument || !hasObserver) {
      const measured = { width: target.clientWidth, height: target.clientHeight, in: target.ownerDocument };
      writeRememberedRoom(document, roomKey, measured);
      setRoom((previous) => (previous.width === measured.width && previous.height === measured.height ? previous : measured));
    }
    if (!hasObserver) return undefined;
    let settled = 0;
    const observer = new win.ResizeObserver((entries) => {
      const next = entries[0]?.contentRect;
      if (!next) return;
      const exact = { width: next.width, height: next.height, in: target.ownerDocument };
      writeRememberedRoom(document, roomKey, exact);
      setRoom((previous) => (Math.abs(previous.width - exact.width) > ROOM_STEP || Math.abs(previous.height - exact.height) > ROOM_STEP ? exact : previous));
      win.clearTimeout(settled);
      settled = win.setTimeout(() => setRoom((previous) => (previous.width === exact.width && previous.height === exact.height ? previous : exact)), SETTLE_MS);
    });
    observer.observe(target);
    return () => {
      win.clearTimeout(settled);
      observer.disconnect();
    };
  }, [element, document, roomKey]);
  return room;
}

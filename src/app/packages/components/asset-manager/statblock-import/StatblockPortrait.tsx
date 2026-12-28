import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TFile, type App } from 'obsidian';
import { ImageOff } from 'lucide-react';
import { TokenLookPortrait } from '../../shared/TokenLookPortrait';
import { RevealImage } from '../../primitives/RevealImage';
import { Skeleton } from '../../primitives/Skeleton';
import type { VaultImageThumbnails } from '../vault-images/vaultImageThumbnails';
import { artSrc, isVideoArt, whenArtSrc } from '../../../../services/artStills';

/** Head start for visible rows before overscan rows enter `VaultImageThumbnails`, so visible rows fill the workers first. */
const OVERSCAN_LOAD_DELAY_MS = 100;

function artFileOf(app: App, imagePath: string | undefined): TFile | null {
  const file = imagePath ? app.vault.getAbstractFileByPath(imagePath) : null;
  return file instanceof TFile ? file : null;
}

export interface StatblockPortraitProps {
  app: App;
  imagePath: string | undefined;
  imported: boolean;
  inView: boolean;
  scrollingFast: boolean;
  thumbnails: VaultImageThumbnails;
}

/** A row's portrait: a worker-made thumbnail for images, or a video's first frame via `artStills`. */
export function StatblockPortrait({
  app, imagePath, imported, inView, scrollingFast, thumbnails,
}: StatblockPortraitProps): React.JSX.Element {
  const file = artFileOf(app, imagePath);
  const filePath = file?.path ?? null;
  const fileMtime = file?.stat.mtime ?? 0;
  const video = filePath !== null && isVideoArt(filePath);
  const initialVideoUrl = file && video ? artSrc(app, file) : null;
  const [loaded, setLoaded] = useState<{ key: string; url: string | null } | null>(null);
  const requestKey = filePath !== null ? `${filePath}|${fileMtime}` : '';
  const fileRef = useRef(file);
  fileRef.current = file;
  const inViewRef = useRef(inView);
  inViewRef.current = inView;
  const loadedKeyRef = useRef<string | null>(null);
  loadedKeyRef.current = loaded?.key ?? null;
  const startPendingRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const current = fileRef.current;
    if (!current || !requestKey || scrollingFast || (video && initialVideoUrl !== null) || loadedKeyRef.current === requestKey) return;
    let active = true;
    let started = false;
    let timer: number | null = null;
    const controller = video ? null : new AbortController();
    const start = (): void => {
      if (!active || started) return;
      started = true;
      startPendingRef.current = null;
      if (timer !== null) { window.clearTimeout(timer); timer = null; }
      if (video) {
        void whenArtSrc(app, current).then((still) => { if (active) setLoaded({ key: requestKey, url: still }); });
        return;
      }
      void thumbnails.load(current, controller!.signal).then((made) => {
        if (active) setLoaded({ key: requestKey, url: made });
      });
    };
    if (inViewRef.current) start();
    else {
      startPendingRef.current = start;
      timer = window.setTimeout(start, OVERSCAN_LOAD_DELAY_MS);
    }
    return () => {
      active = false;
      startPendingRef.current = null;
      if (timer !== null) window.clearTimeout(timer);
      controller?.abort();
    };
  }, [app, requestKey, scrollingFast, video, initialVideoUrl, thumbnails]);

  useEffect(() => {
    if (inView && !scrollingFast) startPendingRef.current?.();
  }, [inView, scrollingFast]);

  const token = useMemo(() => ({ imagePath: imagePath ?? '', showRing: false }), [imagePath]);
  if (!file) return <ImageOff size={20} />;
  const url = video && initialVideoUrl !== null
    ? initialVideoUrl
    : loaded?.key === requestKey ? loaded.url : undefined;
  if (url === undefined) return <Skeleton className="atlas-statblock-import__pending-portrait" live />;
  if (url === null) return <ImageOff size={20} />;
  return imported
    ? <TokenLookPortrait src={url} alt="" token={token} reveal fallback={<ImageOff size={20} />} />
    : <RevealImage src={url} alt="" className="atlas-statblock-import__portrait-img" fallback={<ImageOff size={20} />} />;
}

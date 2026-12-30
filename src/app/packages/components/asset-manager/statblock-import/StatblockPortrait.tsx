import React, { useEffect, useMemo, useState } from 'react';
import { TFile, type App } from 'obsidian';
import { ImageOff } from 'lucide-react';
import { TokenLookPortrait } from '../../shared/TokenLookPortrait';
import { RevealImage } from '../../primitives/RevealImage';
import { Skeleton } from '../../primitives/Skeleton';
import { useVaultThumbnail } from '../vault-images/useVaultThumbnail';
import type { VaultImageThumbnails } from '../vault-images/vaultImageThumbnails';
import { artSrc, isVideoArt, whenArtSrc } from '../../../../services/artStills';

interface StatblockPortraitProps {
  app: App;
  imagePath: string | undefined;
  /** The note's token is in the library: it shows as that token does. */
  imported: boolean;
  /** Rows between this one and the view. */
  rank: number;
  /** The list is flung past this row. */
  paused: boolean;
  thumbnails: VaultImageThumbnails;
}

/** The first frame of `file`, a video: null when it has none, undefined while it is taken. */
function useVideoStill(app: App, file: TFile | null, paused: boolean): string | null | undefined {
  const key = file ? `${file.path}|${file.stat.mtime}` : '';
  // Asking starts taking it, so a row flung past does not ask.
  const known = file && !paused ? artSrc(app, file) : null;
  const [taken, setTaken] = useState<{ key: string; url: string | null } | null>(null);
  const url = known ?? (taken?.key === key ? taken.url : undefined);
  const wanted = file !== null && url === undefined && !paused;
  useEffect(() => {
    if (!file || !wanted) return undefined;
    let current = true;
    void whenArtSrc(app, file).then((still) => { if (current) setTaken({ key, url: still }); });
    return () => { current = false; };
  }, [app, file, key, wanted]);
  return url;
}

/** A row's portrait, never the note's whole picture: a thumbnail of it, or a video's first frame. */
export function StatblockPortrait({ app, imagePath, imported, rank, paused, thumbnails }: StatblockPortraitProps): React.JSX.Element {
  const found = imagePath ? app.vault.getAbstractFileByPath(imagePath) : null;
  const file = found instanceof TFile ? found : null;
  const video = file !== null && isVideoArt(file.path);
  const thumbnail = useVaultThumbnail(video ? null : file, thumbnails, { rank, paused });
  const still = useVideoStill(app, video ? file : null, paused);
  const url = video ? still : thumbnail;
  const token = useMemo(() => ({ imagePath: imagePath ?? '', showRing: false }), [imagePath]);
  if (file && url === undefined) return <Skeleton className="atlas-statblock-import__pending-portrait" live />;
  if (!file || !url) return <ImageOff size={20} />;
  return imported
    ? <TokenLookPortrait src={url} alt="" token={token} fit="card" reveal fallback={<ImageOff size={20} />} />
    : <RevealImage src={url} alt="" className="atlas-statblock-import__portrait-img" fallback={<ImageOff size={20} />} />;
}

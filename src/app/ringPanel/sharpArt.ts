import { useEffect, useState } from 'react';
import { convertWholeArt } from './wholeArt';

/** The address of `file`'s art as large as a token keeps it, once it can be painted; null before, without a file, and for art that cannot be converted. */
export function useSharpArt(file: File | null): string | null {
  const [made, setMade] = useState<{ file: File; url: string } | null>(null);
  useEffect(() => {
    if (!file) return undefined;
    let url: string | null = null;
    let gone = false;
    const make = async (): Promise<void> => {
      const { bytes } = await convertWholeArt(file);
      if (gone) return;
      url = URL.createObjectURL(new Blob([bytes]));
      const image = new Image();
      image.src = url;
      await image.decode();
      if (!gone) setMade({ file, url });
    };
    make().catch((error: unknown) => { if (!gone) console.warn('[TokenCreator] The card keeps its small picture:', error); });
    return () => {
      gone = true;
      setMade(null);
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);
  return made && made.file === file ? made.url : null;
}

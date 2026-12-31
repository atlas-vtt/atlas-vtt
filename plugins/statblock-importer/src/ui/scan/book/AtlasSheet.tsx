import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { artChoiceOf, type FieldMark, type MountSheet, type SheetArt, type SheetHandle, type StatblockSheetProps } from '../../../atlas/atlasLibrary';
import type { DraftStatblock, WrittenFile } from '../../../scanJob/book/bookDraft';
import type { BookTemplate } from '../../../extract/extractionState';
import { asSheetFile } from '../../../ownSchema/tokenFields';
import type { KindTemplates } from '../../../scanJob/kindTemplates';
import type { StatblockFields } from '../../../scanJob/scanJobTypes';

/** The template a sheet is drawn with: one of Atlas's library by id, or one not written yet as its file would hold it. */
export type SheetTemplate = Pick<StatblockSheetProps, 'templateId' | 'template'>;

/**
 * The template the note of a statblock names, its kind's or the book's: by id where the library has it (a chosen one,
 * or a made one an earlier save wrote, as `saved` records it), else as the made template's file will hold it. One made of
 * the book itself is always drawn as the book is read now, without the token's numbers, which stand above it.
 */
export function sheetTemplate(statblock: Pick<DraftStatblock, 'templateId'>, book: BookTemplate, kinds: KindTemplates, saved: readonly WrittenFile[]): SheetTemplate {
  const kind = statblock.templateId;
  const named = kind === null ? book : kinds[kind];
  if (!named) return { templateId: kind ?? book.template.id };
  if (named.own) return { template: asSheetFile(named.template.template) };
  if (!named.made) return { templateId: named.template.id };
  const written = saved.find((file) => file.of.kind === 'template' && (file.of.for ?? null) === kind)?.templateId;
  return written !== undefined ? { templateId: written } : { template: named.template.raw };
}

interface AtlasSheetProps {
  readonly mount: MountSheet;
  readonly template: SheetTemplate;
  readonly values: StatblockFields;
  /** Every value after an edit the user committed in the sheet. */
  readonly onChange: (values: Record<string, unknown>) => void;
  /** The art its Image block shows and where Atlas's token panel hands its choice; without it the block takes no clicks. */
  readonly art?: SheetArt | null;
  /** The doubts shown beside the values they are about, by the key of the value. */
  readonly marks?: Readonly<Record<string, FieldMark>>;
  /** The user accepts the value a mark doubts. */
  readonly onAccept?: (key: string) => void;
  /** The value under the pointer, `null` once it left the values. */
  readonly onHover?: (key: string | null) => void;
  /** The user asks to point at the words of a value on the page. */
  readonly onFix?: (key: string) => void;
  /** The user pressed the line of a value. */
  readonly onPick?: (key: string) => void;
  /** What stands in the sheet's place where Atlas could not mount it. */
  readonly fallback: React.ReactNode;
}

/**
 * A statblock drawn and edited by Atlas's own sheet, as the note panel draws it. It is mounted once,
 * told of every change of template or values (`update`, never mounted again for a value), and taken
 * down with the card. The host keeps the strip's width: nothing the sheet draws widens it.
 */
export function AtlasSheet({ mount, template, values, onChange, art = null, marks, onAccept, onHover, onFix, onPick, fallback }: AtlasSheetProps): React.JSX.Element {
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<SheetHandle | null>(null);
  const sent = useRef<StatblockSheetProps | null>(null);
  const [failed, setFailed] = useState(false);
  /** The value under the pointer, as the sheet last told it: a press is on that one. */
  const hovered = useRef<string | null>(null);
  // The sheet is told again only when what it shows changes, not for every new callback.
  const callbacks = useRef({ onChange, onChoose: art?.onChoose, onPick: art?.pick?.run, onAccept, onHover, onFix });
  callbacks.current = { onChange, onChoose: art?.onChoose, onPick: art?.pick?.run, onAccept, onHover, onFix };
  const fixes = onFix !== undefined;
  const shown = art !== null;
  const src = art?.src ?? null;
  const imagePath = art?.imagePath;
  const collectionId = art?.collectionId;
  const pick = art?.pick?.label;
  const props = useMemo((): StatblockSheetProps => ({
    ...template,
    values,
    onChange: (next) => callbacks.current.onChange(next),
    ...(marks ? { marks } : {}),
    onAccept: (key) => callbacks.current.onAccept?.(key),
    onHover: (key) => {
      hovered.current = key;
      callbacks.current.onHover?.(key);
    },
    ...(fixes ? { onFix: (key: string) => callbacks.current.onFix?.(key) } : {}),
    ...(shown ? {
      art: {
        src,
        ...(imagePath !== undefined ? { imagePath } : {}),
        ...(collectionId !== undefined ? { collectionId } : {}),
        ...(pick !== undefined ? { pick: { label: pick, run: () => callbacks.current.onPick?.() } } : {}),
        onChoose: (choice: unknown) => {
          const read = artChoiceOf(choice);
          if (read) callbacks.current.onChoose?.(read);
        },
      },
    } : {}),
  }), [template, values, marks, fixes, shown, src, imagePath, collectionId, pick]);
  const latest = useRef(props);
  latest.current = props;

  useLayoutEffect(() => {
    const element = host.current;
    if (!element || failed) return undefined;
    try {
      handle.current = mount(element, latest.current);
      sent.current = latest.current;
    } catch (error: unknown) {
      console.error('[Atlas Books] Atlas could not draw the statblock', error);
      setFailed(true);
      return undefined;
    }
    return () => {
      handle.current?.destroy();
      handle.current = null;
      sent.current = null;
    };
  }, [mount, failed]);

  useLayoutEffect(() => {
    if (!handle.current || sent.current === props) return;
    sent.current = props;
    try {
      handle.current.update(props);
    } catch (error: unknown) {
      console.error('[Atlas Books] Atlas could not show the change', error);
    }
  }, [props]);

  if (failed) return <>{fallback}</>;
  return <div ref={host} className="asi-book-sheet" onClickCapture={() => hovered.current !== null && onPick?.(hovered.current)} />;
}

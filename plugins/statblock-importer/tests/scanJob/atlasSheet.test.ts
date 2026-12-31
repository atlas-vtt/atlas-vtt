// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { MountSheet, StatblockSheetProps } from '../../src/atlas/atlasLibrary';
import type { BookTemplate } from '../../src/extract/extractionState';
import type { StatblockFields } from '../../src/scanJob/scanJobTypes';
import { AtlasSheet, sheetTemplate, type SheetTemplate } from '../../src/ui/scan/book/AtlasSheet';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/** Atlas's sheet as a stand-in: it counts what it is told, and holds the props it was told last. */
function atlasSheet(): { mount: MountSheet; mounted: HTMLElement[]; updates: StatblockSheetProps[]; destroyed: number; last: () => StatblockSheetProps | undefined } {
  const seen = { mounted: [] as HTMLElement[], updates: [] as StatblockSheetProps[], destroyed: 0, first: undefined as StatblockSheetProps | undefined };
  return {
    get mounted() { return seen.mounted; },
    get updates() { return seen.updates; },
    get destroyed() { return seen.destroyed; },
    last: () => seen.updates.at(-1) ?? seen.first,
    mount: (host, props) => {
      seen.mounted.push(host);
      seen.first = props;
      return { update: (next) => void seen.updates.push(next), destroy: () => void seen.destroyed++ };
    },
  };
}

function render(element: React.ReactElement): { rerender: (next: React.ReactElement) => void; unmount: () => void; host: HTMLElement } {
  const host = document.createElement('div');
  const root = createRoot(host);
  act(() => root.render(element));
  return { host, rerender: (next) => act(() => root.render(next)), unmount: () => act(() => root.unmount()) };
}

const OWN: SheetTemplate = { templateId: 'builtin:5e-2024-monster' };
const VALUES: StatblockFields = { name: 'Aboleth' };

function sheet(mount: MountSheet, values: StatblockFields, onChange: (values: Record<string, unknown>) => void = () => undefined, template = OWN): React.ReactElement {
  return React.createElement(AtlasSheet, { mount, template, values, onChange, fallback: React.createElement('p', null, 'fields') });
}

describe('a statblock drawn by Atlas\'s sheet', () => {
  it('is mounted once, told of each change of its values, and taken down with its card', () => {
    const atlas = atlasSheet();
    const first = { name: 'Aboleth', ac: 17 };
    const view = render(sheet(atlas.mount, first));
    expect(atlas.mounted).toHaveLength(1);
    expect(atlas.last()).toMatchObject({ templateId: 'builtin:5e-2024-monster', values: first });
    view.rerender(sheet(atlas.mount, first));
    expect(atlas.updates).toEqual([]);
    const edited = { name: 'Aboleth', ac: 18 };
    view.rerender(sheet(atlas.mount, edited));
    expect(atlas.mounted).toHaveLength(1);
    expect(atlas.updates.map((props) => props.values)).toEqual([edited]);
    view.rerender(sheet(atlas.mount, edited, () => undefined, { template: { id: 'deep-dwellers' } }));
    expect(atlas.last()).toMatchObject({ template: { id: 'deep-dwellers' }, values: edited });
    view.unmount();
    expect(atlas.destroyed).toBe(1);
  });

  it('hands what the user edits in it to the card as it is now', () => {
    const atlas = atlasSheet();
    const heard: string[] = [];
    const view = render(sheet(atlas.mount, { ac: 17 }, () => heard.push('first')));
    view.rerender(sheet(atlas.mount, { ac: 17 }, () => heard.push('latest')));
    atlas.last()?.onChange({ ac: 19 });
    expect(heard).toEqual(['latest']);
  });

  it('gives way to the field editors where Atlas cannot mount it, and says so', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const view = render(React.createElement(AtlasSheet, {
      mount: () => {
        throw new Error('No sheet.');
      },
      template: OWN,
      values: { ac: 17 },
      onChange: () => undefined,
      fallback: React.createElement('p', null, 'fields'),
    }));
    expect([view.host.textContent, error.mock.calls.length]).toEqual(['fields', 1]);
  });

  it('shows the art it is handed, is told again only when the picture or collection changes, and hands Atlas\'s choice to the card as it is now', () => {
    const atlas = atlasSheet();
    const chosen: string[] = [];
    const withArt = (src: string | null, name: string, collectionId?: string, imagePath?: string): React.ReactElement => React.createElement(AtlasSheet, {
      mount: atlas.mount, template: OWN, values: VALUES, onChange: () => undefined, fallback: null,
      art: { src, ...(collectionId ? { collectionId } : {}), ...(imagePath ? { imagePath } : {}), onChoose: (choice) => void chosen.push(`${name} ${choice.kind}`) },
    });
    const view = render(withArt(null, 'first'));
    expect(atlas.last()?.art?.src).toBeNull();
    expect(atlas.last()?.art).not.toHaveProperty('collectionId');
    view.rerender(withArt(null, 'second'));
    expect(atlas.updates).toEqual([]);
    view.rerender(withArt('blob:1', 'third', 'c1'));
    expect(atlas.updates.map((props) => [props.art?.src, props.art?.collectionId])).toEqual([['blob:1', 'c1']]);
    expect(atlas.last()?.art).not.toHaveProperty('imagePath');
    atlas.last()?.art?.onChoose({ kind: 'remove' });
    // What is no choice never reaches the card.
    atlas.last()?.art?.onChoose({ kind: 'token', tokenId: 7 } as never);
    expect(chosen).toEqual(['third remove']);
    // Its file goes along, so that Atlas draws a token's art with the token's look.
    view.rerender(withArt('blob:1', 'fourth', 'c1', 'Art/hag.webp'));
    expect(atlas.last()?.art?.imagePath).toBe('Art/hag.webp');
    view.rerender(React.createElement(AtlasSheet, { mount: atlas.mount, template: OWN, values: VALUES, onChange: () => undefined, fallback: null, art: null }));
    expect(atlas.last()).not.toHaveProperty('art');
  });
});

describe('the template a sheet is drawn with', () => {
  const chosen: BookTemplate = { made: false, template: { id: 'builtin:5e-2024-monster', name: '5E', builtIn: true, template: {} as BookTemplate['template']['template'], raw: {} } };
  const made: BookTemplate = { made: true, template: { id: 'deep-dwellers-1', name: 'Deep Dwellers', builtIn: false, template: {} as BookTemplate['template']['template'], raw: { id: 'deep-dwellers-1' } } };

  const written = (kind: string | null, templateId: string) => [{ of: kind === null ? { kind: 'template' } as const : { kind: 'template', for: kind } as const, path: `${templateId}.json`, written: 'w', made: 'm', templateId }];

  it('is the statblock\'s own, else the book\'s by id, else the made one as its file will hold it', () => {
    expect(sheetTemplate({ templateId: 'ships' }, made, {}, [])).toEqual({ templateId: 'ships' });
    expect(sheetTemplate({ templateId: null }, chosen, {}, [])).toEqual({ templateId: 'builtin:5e-2024-monster' });
    expect(sheetTemplate({ templateId: null }, made, {}, [])).toEqual({ template: { id: 'deep-dwellers-1' } });
    expect(sheetTemplate({ templateId: null }, made, {}, written(null, 'deep-dwellers-0'))).toEqual({ templateId: 'deep-dwellers-0' });
  });

  it('is the copy of its kind\'s template that takes the fields it lacks, as its file will hold it until a save wrote it', () => {
    const ships: BookTemplate = { made: true, template: { id: 'ships-2', name: 'Ships 2', builtIn: false, template: {} as BookTemplate['template']['template'], raw: { id: 'ships-2' } } };
    const kinds = { ships: { ...ships, name: 'Ships', lacks: [{ key: 'crew', statblocks: 2 }] } };
    expect(sheetTemplate({ templateId: 'ships' }, chosen, kinds, written(null, 'deep-dwellers-0'))).toEqual({ template: { id: 'ships-2' } });
    expect(sheetTemplate({ templateId: 'ships' }, chosen, kinds, written('ships', 'ships-0'))).toEqual({ templateId: 'ships-0' });
    expect(sheetTemplate({ templateId: 'ships' }, chosen, { ships: { ...kinds.ships, made: false, template: { ...ships.template, id: 'ships' } } }, [])).toEqual({ templateId: 'ships' });
  });
});

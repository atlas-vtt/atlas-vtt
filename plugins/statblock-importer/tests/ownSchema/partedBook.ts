import { makeTextBook } from '../fixtures/pdf/makeTextBook';

/** Creatures in words of their own, most with a strip of names over numbers, of which the third goes on in the next column and the sixth on the next page. */
export function partedBook(): ReturnType<typeof makeTextBook> {
  const black = { r: 0.1, g: 0.1, b: 0.1 };
  const names = ['Fen Stalker', 'Bog Hound', 'Ash Beetle', 'Mire Toad', 'Reed Drake', 'Salt Spider', 'Peat Crab', 'Moss Wolf'];
  return makeTextBook({ fonts: { name: 'Quill-Bold', body: 'Quill-Regular', label: 'Quill-SemiBold' }, nameSize: 14, bodySize: 9, nameColour: black }, names.map((name, at) => ({
    name,
    lines: [
      `It waits where the water is ${at + 2} feet deep and comes out when the light is gone.`,
      { label: 'Vitality', text: `${15 + 5 * at}`, then: { label: 'Shell', text: `${12 + at}` } },
      { label: 'Quickness', text: `+${at}`, then: { label: 'Speed', text: `${25 + 5 * at} ft.` } },
      ...(at === 2 || at === 5 ? [] : ['BODY          MIND          WILL', `${10 + at}                 ${7 + at}                 ${3 + at}`]),
      { label: 'Senses', text: `smell ${30 + 10 * at} ft.` },
      `Claw Attack. Deals ${at + 2} slashing damage on a hit.`,
    ],
    ...(at === 2 || at === 5 ? { breaksAt: 2 } : {}),
  })));
}

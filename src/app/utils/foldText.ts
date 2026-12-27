/** A text as searches compare it: lower case and without accents, so "fahrmann" finds "Fährmann". */
export const foldText = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

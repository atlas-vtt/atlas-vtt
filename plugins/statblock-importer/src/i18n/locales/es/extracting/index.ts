import type { Translation } from '../../../types';
import { book } from './book';
import { entry } from './entry';
import { existing } from './existing';
import { fix } from './fix';
import { found } from './found';
import { library } from './library';
import { print } from './print';
import { reader } from './reader';
import { review } from './review';
import { scan } from './scan';
import { teach } from './teach';

export const extractingTexts: Translation = {
  ...book,
  ...entry,
  ...existing,
  ...fix,
  ...found,
  ...library,
  ...print, ...reader,
  ...review,
  ...scan,
  ...teach,
};

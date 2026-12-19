import { atlas } from './atlas';
import { book } from './book';
import { entry } from './entry';
import { existing } from './existing';
import { fix } from './fix';
import { found } from './found';
import { kit } from './kit';
import { library } from './library';
import { panel } from './panel';
import { reader } from './reader';
import { recognition } from './recognition';
import { review } from './review';
import { scan } from './scan';
import { shell } from './shell';
import { teach } from './teach';
import { template } from './template';
import { tokens } from './tokens';
import { undo } from './undo';
import { watch } from './watch';

/** The importer's English texts: the source every other language translates. */
export const en = { ...atlas, ...book, ...entry, ...existing, ...fix, ...found, ...kit, ...library, ...panel, ...reader, ...recognition, ...review, ...scan, ...shell, ...teach, ...template, ...tokens, ...undo, ...watch };

import { BUILD_EXTRACTS } from '../../../plugin/extracts';
import { atlas } from './atlas';
import { book } from './book';
import { cut } from './cut';
import { entry } from './entry';
import { fix } from './fix';
import { former } from './former';
import { found } from './found';
import { kit } from './kit';
import { library } from './library';
import { panel } from './panel';
import { reader } from './reader';
import { recognition } from './recognition';
import { scan } from './scan';
import { shell } from './shell';
import { teach } from './teach';
import { template } from './template';
import { tokens } from './tokens';
import { undo } from './undo';
import { watch } from './watch';
import { extractingTexts } from './extracting';

const releaseTexts = { ...atlas, ...book, ...cut, ...entry, ...fix, ...former, ...found, ...kit, ...library, ...panel, ...reader, ...recognition, ...scan, ...shell, ...teach, ...template, ...tokens, ...undo, ...watch };

/**
 * The importer's English texts: the source every other language translates. A build that extracts no statblocks
 * leaves out the texts only extraction shows.
 */
export const en: typeof releaseTexts & Partial<typeof extractingTexts> = { ...releaseTexts, ...(BUILD_EXTRACTS ? extractingTexts : {}) };

import { labelFromKey } from '../atlasModel/statblocks/model/fieldKeys';
import { t, type MessageKey } from '../i18n';
import { scoreName } from './builtInScores';
import type { AbilityKind, DetailKind, Doubt, PlainKind } from './doubtKind';

/** A Doubt in the user's words (`doubtKind.ts` holds its kinds); one this version does not know is said with its stored form. */

const PLAIN: Readonly<Record<PlainKind, MessageKey>> = {
  'ac-from-layer': 'scan.flag.acFromLayer',
  'ac-unread': 'scan.flag.acUnread',
  'ac-doubtful': 'scan.flag.acDoubtful',
  'no-ac': 'scan.flag.noAc',
  'initiative-unchecked': 'scan.flag.initiativeUnchecked',
  'hp-unchecked': 'scan.flag.hpUnchecked',
  'no-hp': 'scan.flag.noHp',
  'no-speed': 'scan.flag.noSpeed',
  'no-cr': 'scan.flag.noCr',
  'cr-unread': 'scan.flag.crUnread',
  'cr-xp-differ': 'scan.flag.crXpDiffer',
  'pb-differs': 'scan.flag.pbDiffers',
  'no-name': 'scan.flag.noName',
  'name-unverified': 'scan.flag.nameUnverified',
  'no-meta': 'scan.flag.noMeta',
  'heading-unresolved': 'scan.flag.headingUnresolved',
  'added-by-hand': 'book.flag.addedByHand',
  'box-unread': 'book.flag.boxUnread',
  'box-not-read': 'book.flag.boxNotRead',
  'box-of-two': 'print.doubt.two',
  'box-short': 'print.doubt.short',
  'page-pictured': 'print.doubt.pictured',
};

const SECTIONS: Readonly<Record<string, MessageKey>> = {
  traits: 'scan.section.traits', actions: 'scan.section.actions', bonus_actions: 'scan.section.bonus_actions',
  reactions: 'scan.section.reactions', legendary_actions: 'scan.section.legendary_actions',
};

const sectionName = (section: string): string => {
  const key = SECTIONS[section];
  return key ? t(key) : labelFromKey(section);
};

const DETAILED: Readonly<Record<DetailKind, (detail: string) => string>> = {
  'ac-differs': (value) => t('scan.flag.acDiffers', { value }),
  'heading-inferred': (section) => t('scan.flag.headingInferred', { section: sectionName(section) }),
  stray: (text) => t('scan.flag.stray', { text }),
  'table-rows': () => t('scan.flag.tableRows'),
  'field-check': (key) => t('scan.flag.fieldCheck', { field: labelFromKey(key) }),
  'field-misfit': (key) => t('scan.flag.fieldMisfit', { field: labelFromKey(key) }),
  'print-letters': () => t('print.doubt.letters'),
  'print-number': () => t('print.doubt.number'),
  'print-cut': () => t('print.doubt.cut'),
  'print-mixed': () => t('print.doubt.mixed'),
  'print-unlike': () => t('print.doubt.unlike'),
  'print-name': () => t('print.doubt.name'),
  'print-empty': () => t('print.doubt.empty'),
  'print-drawn': () => t('print.doubt.drawn'),
  'print-check': () => t('print.doubt.check'),
  'token-twice': () => t('print.doubt.tokenTwice'),
  'token-none': () => t('print.doubt.tokenNone'),
  'token-sign': () => t('print.doubt.tokenSign'),
  'token-unsure': () => t('print.doubt.tokenUnsure'),
};

const ABILITY: Readonly<Record<AbilityKind, MessageKey>> = {
  'ability-doubtful': 'scan.flag.abilityDoubtful',
  'ability-ambiguous': 'scan.flag.abilityAmbiguous',
};

const has = <K extends string>(table: Readonly<Record<K, unknown>>, key: string): key is K => Object.prototype.hasOwnProperty.call(table, key);

export function doubtText(doubt: Doubt): string {
  const { kind, detail } = doubt;
  if (kind === 'other') return t('scan.flag.other', { flag: doubt.flag });
  if (has(PLAIN, kind)) return t(PLAIN[kind]);
  if (has(DETAILED, kind)) return DETAILED[kind](detail);
  return t(ABILITY[kind], { ability: scoreName(detail) ?? detail });
}

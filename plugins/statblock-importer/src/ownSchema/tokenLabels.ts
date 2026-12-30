import { t } from '../i18n';
import type { TokenLabels } from './tokenFields';

/** The user's words for the numbers a token takes; the worker, which speaks no language, is handed them. */
export const tokenLabels = (): TokenLabels => ({ 'hit-points': t('token.hitPoints'), armour: t('token.armour'), initiative: t('token.initiative') });

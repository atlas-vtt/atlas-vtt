// @vitest-environment jsdom
import { afterEach } from 'vitest';
import { closeTables, describeEvenings } from '../helpers/readingsEvening';

afterEach(closeTables);

describeEvenings('with a new start of Obsidian after every step');

// @vitest-environment jsdom
import { afterEach } from 'vitest';
import { closeTables, describeEvenings } from '../helpers/readingsEvening';

afterEach(closeTables);

describeEvenings('beside a second device');

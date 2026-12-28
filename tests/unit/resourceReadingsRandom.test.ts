// @vitest-environment jsdom
import { describeRandomEvenings } from '../helpers/readingsRandom';

// `resourceReadingsRandomLong.test.ts`, by hand, plays a thousand
describeRandomEvenings(0, 100);

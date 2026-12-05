import {propertyTest, setupParityServer} from './harness.ts';
import {divergences, generate, run} from './retry-cases.ts';

setupParityServer();

/* The space this explores, and what is outside it: see `retry-cases.ts`. */
propertyTest('an afterResponse retry sends the credentials and the body got sends', {
  claim:
    'src/CLAUDE.md, the rules and how they are checked: handed back, what changed counts; an object of the ' +
    "hook's own carries in-place writes as values, and on another origin keeps only what it names.",
  cases: Number(process.env['RETRY_CASES'] ?? 600),
  generate,
  run,
  divergences,
});

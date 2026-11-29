/** Serve the test fixture sites locally for manual runs: [PORT=4173] node scripts/serve-fixtures.ts */
import { startFixtureServer } from '../tests/helpers/server.ts';

const server = await startFixtureServer(Number(process.env.PORT ?? 0));
console.log(
  `Fixtures at ${server.origin}/basic/, ${server.origin}/dark/, ${server.origin}/class-theme/`,
);
console.log(
  `Try: node skills/mimic-design/scripts/mimic.mjs analyze ${server.origin}/basic/ --out .mimic --force`,
);
console.log('Ctrl+C to stop.');

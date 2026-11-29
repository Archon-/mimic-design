import { main } from './main.ts';

// Entry point bundled into skills/mimic-design/scripts/mimic.mjs.
process.exitCode = await main(process.argv.slice(2));

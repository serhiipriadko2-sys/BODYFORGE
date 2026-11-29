// Explicit offline study. Prints aggregate JSON only; no profile or file writes.
import { runEconomyStudy, candidateBalance } from '../src/lib/economySimulation.ts';
const args = process.argv.slice(2);
if (args.length > 1) throw Error('Usage: node qa/economy-simulation.mjs [explicit-candidate-JSON]');
const config = args.length ? JSON.parse(args[0]) : null;
if (args.length && (!config || typeof config !== 'object' || Array.isArray(config) ||
    Object.keys(config).length !== 2 || typeof config.name !== 'string' ||
    !config.changes || typeof config.changes !== 'object' || Array.isArray(config.changes))) {
  throw Error('Candidate requires name and changes');
}
const baseline = runEconomyStudy(501, 32, 60);
const candidate = config ? runEconomyStudy(501, 32, 60, candidateBalance(config.name, config.changes)) : null;
console.log(JSON.stringify({ baseline, candidate, interpretation: 'Synthetic scenarios, not observed player behavior or a training prescription.' }, null, 2));

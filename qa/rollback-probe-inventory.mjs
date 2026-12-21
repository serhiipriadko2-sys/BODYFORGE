// Inventory and URL comparisons shared by the rollback probe and its tests.
export function expectedShellKeys(fileKeys, workerPath, runtimePins) {
  const excluded = new Set(runtimePins.map(pin => pin.key));
  return [...fileKeys].filter(key => key !== workerPath && !excluded.has(key)).sort();
}

export function expectedTrainingCount(fileKeys, workerPath, pins) {
  const keys = new Set([...fileKeys].filter(key => key !== workerPath));
  for (const pin of pins) keys.add(pin.key);
  return keys.size;
}

export function allPinsServedByWorker(pins, responses, origin) {
  return pins.every(pin => responses.has(new URL(pin.key, origin).href));
}

const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const appendOnly = (base, next) => next.length >= base.length && equal(base, next.slice(0, base.length));
const counters = (base, local, remote) => Object.fromEntries(
  [...new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])].map(key => {
    const before = Number(base[key]) || 0;
    const left = Number(local[key]) || 0;
    const right = Number(remote[key]) || 0;
    if (left < before || right < before) throw new Error('conflict');
    return [key, left + right - before];
  })
);

export function mergeSnapshots(base, local, remote) {
  if (equal(local, remote) || equal(remote, base)) return local;
  if (equal(local, base)) return remote;

  // Redemption changes round boundaries, so concurrent changes need a choice.
  for (const field of ['history', 'baseline', 'setBaseline']) {
    if (!equal(local[field], base[field]) || !equal(remote[field], base[field])) throw new Error('conflict');
  }

  const merged = {...base};
  const appendFields = ['sets', 'timedSessions'];
  const countFields = ['days', 'totals'];
  const repeatedTimedSessions = [];
  for (const field of appendFields) {
    if (!appendOnly(base[field], local[field]) || !appendOnly(base[field], remote[field])) throw new Error('conflict');
    const remoteAdded = remote[field].slice(base[field].length);
    const remoteIds = new Set(remoteAdded.map(record => record.id).filter(Boolean));
    const localAdded = local[field].slice(base[field].length).filter(record => {
      if (!remoteIds.has(record.id)) return true;
      if (field === 'timedSessions') repeatedTimedSessions.push(record);
      return false;
    });
    merged[field] = [...base[field], ...remoteAdded, ...localAdded];
  }
  for (const field of countFields) merged[field] = counters(base[field], local[field], remote[field]);
  for (const entry of repeatedTimedSessions) {
    merged.days[entry.day] -= entry.seconds;
    if (Object.hasOwn(merged.totals, entry.exercise)) merged.totals[entry.exercise] -= entry.seconds;
  }

  for (const field of Object.keys(base)) {
    if (appendFields.includes(field) || countFields.includes(field)) continue;
    const leftChanged = !equal(local[field], base[field]);
    const rightChanged = !equal(remote[field], base[field]);
    if (field !== 'lastAction' && leftChanged && rightChanged && !equal(local[field], remote[field])) throw new Error('conflict');
    merged[field] = leftChanged ? local[field] : remote[field];
  }
  return merged;
}

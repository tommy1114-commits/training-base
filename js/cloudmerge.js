const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// A saved record can be kept or removed; new records are appended.
function recordChanges(base, next) {
  const removed = [];
  let index = 0;
  for (const record of base) {
    if (equal(record, next[index])) index++;
    else if (record.id) removed.push(record);
    else throw new Error('conflict');
  }
  const added = next.slice(index);
  const knownIds = new Set(base.map(record => record.id).filter(Boolean));
  if (added.some(record => !record.id || knownIds.has(record.id))) throw new Error('conflict');
  return {removed, added};
}

function mergeValue(base, local, remote) {
  if (equal(local, remote) || equal(remote, base)) return local;
  if (equal(local, base)) return remote;
  throw new Error('conflict');
}

function mergeMap(base, local, remote) {
  return Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])]
    .map(key => [key, mergeValue(base[key], local[key], remote[key])])
    .filter(([, value]) => value !== undefined));
}
const counters = (base, local, remote) => Object.fromEntries(
  [...new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])].map(key => {
    const before = Number(base[key]) || 0;
    const left = Number(local[key]) || 0;
    const right = Number(remote[key]) || 0;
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
  const repeatedTimedChanges = [];
  for (const field of appendFields) {
    const left = recordChanges(base[field], local[field]);
    const right = recordChanges(base[field], remote[field]);
    const removedIds = new Set([...left.removed, ...right.removed].map(record => record.id));
    const rightRemovedIds = new Set(right.removed.map(record => record.id));
    const rightAdded = new Map(right.added.map(record => [record.id, record]));

    if (field === 'sets' && base[field].slice(0, base.setBaseline).some(record => removedIds.has(record.id))) {
      throw new Error('conflict');
    }
    if (field === 'timedSessions') {
      for (const record of left.removed.filter(record => rightRemovedIds.has(record.id))) repeatedTimedChanges.push([record, 1]);
    }

    const localAdded = left.added.filter(record => {
      if (!rightAdded.has(record.id)) return true;
      if (!equal(record, rightAdded.get(record.id))) throw new Error('conflict');
      if (field === 'timedSessions') repeatedTimedChanges.push([record, -1]);
      return false;
    });
    merged[field] = [...base[field].filter(record => !removedIds.has(record.id)), ...right.added, ...localAdded];
  }
  for (const field of countFields) merged[field] = counters(base[field], local[field], remote[field]);
  for (const [entry, direction] of repeatedTimedChanges) {
    merged.days[entry.day] += entry.seconds * direction;
    if (Object.hasOwn(merged.totals, entry.exercise)) merged.totals[entry.exercise] += entry.seconds * direction;
  }
  for (const field of countFields) {
    if (Object.values(merged[field]).some(value => value < 0)) throw new Error('conflict');
  }
  for (const day of Object.keys(merged.days)) {
    if (merged.days[day] === 0) delete merged.days[day];
  }

  for (const field of Object.keys(base)) {
    if (appendFields.includes(field) || countFields.includes(field)) continue;
    if (field === 'lastAction') merged[field] = equal(local[field], base[field]) ? remote[field] : local[field];
    else if (field === 'settings' || field === 'setDefaults') merged[field] = mergeMap(base[field], local[field], remote[field]);
    else merged[field] = mergeValue(base[field], local[field], remote[field]);
  }

  return merged;
}

/**
 * Three-way merge for one synced field, so two devices editing the same field
 * keep each other's work instead of the last save winning.
 *
 *   base   — what this device's edit started from (the field as last seen)
 *   local  — this device's new value
 *   server — the field as the server has it now
 *
 * Maps merge key by key. Lists whose items all carry a unique `id` (journal
 * entries, goals, tasks) merge item by item: additions from both sides stay,
 * a delete wins over an untouched item, and an edit wins over a delete.
 * Anything else (numbers, strings, plain lists, Firestore timestamps) keeps
 * this device's value, which is the old behavior.
 */
import { isEqual } from "./stableEqual";

type Id = string | number;
type Plain = Record<string, unknown>;

const isPlain = (value: unknown): value is Plain =>
  !!value && typeof value === "object" && !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

const idOf = (value: unknown): Id | undefined => {
  if (!isPlain(value)) return undefined;
  const id = value.id;
  return typeof id === "string" || typeof id === "number" ? id : undefined;
};

const keyedList = (value: unknown): value is Plain[] => {
  if (!Array.isArray(value)) return false;
  const ids = value.map(idOf);
  return ids.every(id => id !== undefined) && new Set(ids).size === ids.length;
};

const absent = (value: unknown) => value === undefined || value === null;

export function mergeThreeWay(base: unknown, local: unknown, server: unknown): unknown {
  if (isEqual(local, base)) return server;
  if (isEqual(server, base) || isEqual(server, local)) return local;

  if (isPlain(local) && isPlain(server) && (absent(base) || isPlain(base))) {
    const before: Plain = isPlain(base) ? base : {};
    const out: Plain = {};
    for (const key of new Set([...Object.keys(server), ...Object.keys(local)])) {
      const inLocal = key in local, inServer = key in server, inBase = key in before;
      if (!inLocal) {
        // Deleted here: honor it unless the server changed the value meanwhile.
        if (inBase && isEqual(server[key], before[key])) continue;
        out[key] = server[key];
      } else if (!inServer) {
        // Deleted on the server: honor it unless this device changed the value.
        if (inBase && isEqual(local[key], before[key])) continue;
        out[key] = local[key];
      } else {
        out[key] = mergeThreeWay(inBase ? before[key] : undefined, local[key], server[key]);
      }
    }
    return out;
  }

  if (keyedList(local) && keyedList(server) && (absent(base) || keyedList(base))) {
    const before = new Map((Array.isArray(base) ? base : []).map(item => [idOf(item)!, item]));
    const mine = new Map(local.map(item => [idOf(item)!, item]));
    const out: Plain[] = [];
    for (const theirs of server) {
      const id = idOf(theirs)!;
      if (mine.has(id)) out.push(mergeThreeWay(before.get(id), mine.get(id), theirs) as Plain);
      else if (!before.has(id) || !isEqual(before.get(id), theirs)) out.push(theirs); // added or edited there
      // else: deleted here and untouched there
    }
    const placed = new Set(out.map(idOf));
    local.forEach((item, index) => {
      const id = idOf(item)!;
      if (placed.has(id)) return;
      if (before.has(id) && isEqual(before.get(id), item)) return; // deleted there, untouched here
      // Keep this device's ordering: after the nearest earlier item that survived.
      let at = 0;
      for (let i = index - 1; i >= 0; i--) {
        const found = out.findIndex(o => idOf(o) === idOf(local[i]));
        if (found !== -1) { at = found + 1; break; }
      }
      out.splice(at, 0, item);
      placed.add(id);
    });
    return out;
  }

  return local;
}

/** True when mergeThreeWay can combine two versions instead of picking one. */
export const isMergeable = (value: unknown) => isPlain(value) || keyedList(value);

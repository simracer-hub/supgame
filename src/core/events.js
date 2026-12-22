// Tiny event bus. Fixed-arity emit (a, b, c) so emitting never allocates an args array.

const listeners = new Map();

export function on(type, fn) {
  let list = listeners.get(type);
  if (!list) listeners.set(type, (list = []));
  list.push(fn);
  return () => off(type, fn);
}

export function off(type, fn) {
  const list = listeners.get(type);
  if (!list) return;
  const i = list.indexOf(fn);
  if (i >= 0) list.splice(i, 1);
}

export function emit(type, a, b, c) {
  const list = listeners.get(type);
  if (!list) return;
  for (let i = 0; i < list.length; i++) list[i](a, b, c);
}

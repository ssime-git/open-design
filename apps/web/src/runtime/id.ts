export function createClientId(prefix = 'od'): string {
  const maybeUuid = globalThis.crypto?.randomUUID;
  if (typeof maybeUuid === 'function') {
    return maybeUuid.call(globalThis.crypto);
  }

  const time = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${time}-${rand}`;
}

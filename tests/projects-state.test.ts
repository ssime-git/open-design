import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProject } from '../src/state/projects';

const cryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
const originalFetch = globalThis.fetch;

describe('createProject id generation', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    if (cryptoDescriptor) {
      Object.defineProperty(globalThis, 'crypto', cryptoDescriptor);
    }
    globalThis.fetch = originalFetch;
  });

  it('falls back when crypto.randomUUID is unavailable', async () => {
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: {},
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        project: { id: 'fallback-id', name: 'Deck', createdAt: 1, updatedAt: 1 },
        conversationId: 'conv-1',
      }),
    });
    globalThis.fetch = fetchMock as typeof fetch;

    const result = await createProject({
      name: 'Deck',
      skillId: null,
      designSystemId: null,
      metadata: { kind: 'deck', speakerNotes: false },
    });

    expect(result).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0]!;
    const body = JSON.parse(String(init?.body));
    expect(body.id).toMatch(/^od-[a-z0-9]+-[a-z0-9]+$/);
    expect(body.name).toBe('Deck');
  });
});

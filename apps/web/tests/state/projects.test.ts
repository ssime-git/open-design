import { afterEach, describe, expect, it, vi } from 'vitest';

import { createProject } from '../../src/state/projects';

const originalCrypto = globalThis.crypto;
const originalFetch = globalThis.fetch;

afterEach(() => {
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: originalCrypto,
  });
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe('createProject', () => {
  it('falls back to a client id when randomUUID is unavailable', async () => {
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: {},
    });

    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          project: { id: 'project-1', name: 'Project 1' },
          conversationId: 'conversation-1',
        }),
        {
          headers: { 'Content-Type': 'application/json' },
          status: 200,
        },
      );
    });
    globalThis.fetch = fetchMock as typeof fetch;

    await expect(
      createProject({
        name: 'Project 1',
        skillId: null,
        designSystemId: null,
      }),
    ).resolves.toEqual({
      project: { id: 'project-1', name: 'Project 1' },
      conversationId: 'conversation-1',
    });

    const [, init] = fetchMock.mock.calls[0] as unknown as Parameters<typeof fetch>;
    const body = JSON.parse(String((init as RequestInit).body)) as {
      id: string;
      name: string;
    };

    expect(body.name).toBe('Project 1');
    expect(body.id).toMatch(/^od-[a-z0-9]+-[a-z0-9]+$/);
  });
});

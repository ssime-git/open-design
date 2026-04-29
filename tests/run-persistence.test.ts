import { describe, expect, it, vi } from 'vitest';
import { lookupActiveRun, startDaemonRun } from '../src/providers/daemon';

describe('daemon run helpers', () => {
  it('starts a run and returns its summary', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ run: { runId: 'run-1', status: 'running' } }),
    }) as typeof fetch;

    const run = await startDaemonRun({
      agentId: 'claude',
      history: [],
      systemPrompt: 'test',
      projectId: 'proj-1',
      conversationId: 'conv-1',
      assistantMessageId: 'msg-1',
      signal: new AbortController().signal,
    });

    expect(run?.runId).toBe('run-1');
  });

  it('looks up an active run for a conversation', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ run: { runId: 'run-2', status: 'running' } }),
    }) as typeof fetch;

    const run = await lookupActiveRun('proj-1', 'conv-1');
    expect(run?.runId).toBe('run-2');
  });
});

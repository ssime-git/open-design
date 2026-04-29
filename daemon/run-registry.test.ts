import { describe, expect, it } from 'vitest';
import { createRunRegistry } from './run-registry.js';

describe('run registry', () => {
  it('replays buffered events to late subscribers', () => {
    const registry = createRunRegistry();
    registry.create({
      runId: 'run-1',
      projectId: 'proj-1',
      conversationId: 'conv-1',
      assistantMessageId: 'msg-1',
      agentId: 'opencode',
    });

    registry.pushEvent('run-1', 'agent', { type: 'text_delta', delta: 'hello' });
    const seen = [];
    const sub = registry.subscribe('run-1', (event, data) => {
      seen.push({ event, data });
    });

    expect(seen).toEqual([
      { event: 'agent', data: { type: 'text_delta', delta: 'hello' } },
    ]);
    sub.close();
  });

  it('marks terminal status and keeps final runs queryable by conversation', () => {
    const registry = createRunRegistry();
    registry.create({
      runId: 'run-2',
      projectId: 'proj-1',
      conversationId: 'conv-1',
      assistantMessageId: 'msg-2',
      agentId: 'claude',
    });

    registry.finish('run-2', { status: 'completed' });

    const summary = registry.getSummaryByConversation('proj-1', 'conv-1');
    expect(summary?.runId).toBe('run-2');
    expect(summary?.status).toBe('completed');
    expect(summary?.endedAt).not.toBeNull();
  });
});

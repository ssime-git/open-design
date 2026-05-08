import { describe, expect, it } from 'vitest';

import { latestActivityFromEvents } from '../../src/runtime/activity';
import type { AgentEvent } from '../../src/types';

describe('latestActivityFromEvents', () => {
  it('returns null for plain text-only streams', () => {
    expect(latestActivityFromEvents([{ kind: 'text', text: 'hello' }])).toBeNull();
  });

  it('summarizes the latest concrete tool use with a target', () => {
    const events: AgentEvent[] = [
      { kind: 'status', label: 'thinking' },
      {
        kind: 'tool_use',
        id: 'tool-1',
        name: 'Write',
        input: { file_path: 'src/App.tsx' },
      },
    ];

    expect(latestActivityFromEvents(events)).toEqual({
      kind: 'tool_use',
      label: 'Writing',
      target: 'src/App.tsx',
    });
  });

  it('skips successful tool results and keeps the previous concrete activity', () => {
    const events: AgentEvent[] = [
      {
        kind: 'tool_use',
        id: 'tool-1',
        name: 'Bash',
        input: { command: 'pnpm test' },
      },
      {
        kind: 'tool_result',
        toolUseId: 'tool-1',
        content: 'ok',
        isError: false,
      },
    ];

    expect(latestActivityFromEvents(events)).toEqual({
      kind: 'tool_use',
      label: 'Running',
      target: 'pnpm test',
    });
  });

  it('surfaces error tool results', () => {
    expect(
      latestActivityFromEvents([
        {
          kind: 'tool_result',
          toolUseId: 'tool-1',
          content: 'failed',
          isError: true,
        },
      ]),
    ).toEqual({ kind: 'tool_result', label: 'Error', isError: true });
  });
});

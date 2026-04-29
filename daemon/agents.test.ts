import { describe, expect, it } from 'vitest';
import { AGENT_DEFS } from './agents.js';

describe('agent argument builders', () => {
  it('builds the OpenCode command without stdin mode or removed flags', () => {
    const opencode = AGENT_DEFS.find((agent) => agent.id === 'opencode');
    expect(opencode).toBeDefined();

    const args = opencode!.buildArgs('Continue the implementation.', [], [], {});

    expect(args).toEqual(['run', '--format', 'json', 'Continue the implementation.']);
    expect(args).not.toContain('--dangerously-skip-permissions');
    expect(opencode!.promptViaStdin).not.toBe(true);
  });
});

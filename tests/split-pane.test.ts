import { describe, expect, it } from 'vitest';
import { clampChatPaneWidth } from '../src/runtime/split-pane';

describe('split pane sizing', () => {
  it('keeps the chat and workspace inside usable bounds', () => {
    expect(clampChatPaneWidth(200, 1200)).toBe(320);
    expect(clampChatPaneWidth(900, 1200)).toBe(780);
    expect(clampChatPaneWidth(520, 1200)).toBe(520);
  });

  it('keeps a usable chat width when the container is narrow', () => {
    expect(clampChatPaneWidth(500, 680)).toBe(320);
  });
});

export const DEFAULT_CHAT_PANE_WIDTH = 460;
export const MIN_CHAT_PANE_WIDTH = 320;
export const MIN_WORKSPACE_PANE_WIDTH = 420;

export function clampChatPaneWidth(
  width: number,
  containerWidth: number,
  {
    minChat = MIN_CHAT_PANE_WIDTH,
    minWorkspace = MIN_WORKSPACE_PANE_WIDTH,
  }: { minChat?: number; minWorkspace?: number } = {},
): number {
  if (!Number.isFinite(width)) return DEFAULT_CHAT_PANE_WIDTH;
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) {
    return Math.max(minChat, Math.round(width));
  }

  const maxChat = Math.max(minChat, Math.floor(containerWidth - minWorkspace));
  return Math.min(maxChat, Math.max(minChat, Math.round(width)));
}

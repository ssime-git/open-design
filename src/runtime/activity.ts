import type { AgentEvent } from '../types';

export type LiveActivity = {
  kind: 'tool_use' | 'tool_result' | 'status';
  label: string;
  target?: string;
  isError?: boolean;
};

const TOOL_LABELS: Record<string, string> = {
  Read: 'Reading',
  Write: 'Writing',
  Edit: 'Editing',
  Bash: 'Running',
  TodoWrite: 'Updating todos',
  Glob: 'Searching',
  Grep: 'Searching',
};

const STATUS_LABELS: Record<string, string | undefined> = {
  initializing: 'Booting agent',
  starting: 'Starting',
  requesting: 'Requesting',
  thinking: 'Thinking',
  streaming: 'Streaming',
};

function humanizeToolName(name: string): string {
  return TOOL_LABELS[name] ?? name;
}

function humanizeStatusLabel(label: string): string {
  return STATUS_LABELS[label] ?? label.charAt(0).toUpperCase() + label.slice(1);
}

function extractTarget(ev: Extract<AgentEvent, { kind: 'tool_use' }>): string {
  const input = ev.input as Record<string, unknown> | null;
  if (!input) return '';
  if (typeof input.file_path === 'string') return input.file_path;
  if (typeof input.command === 'string') return input.command;
  if (typeof input.query === 'string') return input.query;
  if (typeof input.pattern === 'string') return input.pattern;
  return '';
}

/**
 * Derive the most recent observable activity from a stream of AgentEvents.
 * Returns null when the agent emits only plain text (no structured events),
 * which is the correct fallback to a generic "Running…" indicator.
 */
export function latestActivityFromEvents(events: AgentEvent[]): LiveActivity | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i]!;
    if (ev.kind === 'tool_use') {
      const target = extractTarget(ev);
      return { kind: 'tool_use', label: humanizeToolName(ev.name), target };
    }
    if (ev.kind === 'tool_result') {
      if (ev.isError) {
        return { kind: 'tool_result', label: 'Error', isError: true };
      }
      // Skip completed-success tool_results — they’re not an *ongoing* activity.
      continue;
    }
    if (ev.kind === 'status') {
      // "streaming" is too generic; prefer the previous concrete event.
      if (ev.label === 'streaming' || ev.label === 'working') continue;
      return {
        kind: 'status',
        label: humanizeStatusLabel(ev.label),
        target: ev.detail,
      };
    }
  }
  return null;
}

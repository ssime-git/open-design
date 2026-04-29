/**
 * Daemon provider — fetch-based SSE client for /api/chat. The daemon can
 * emit three event streams depending on the agent's streamFormat:
 *   - 'agent'   : typed events emitted by Claude Code's stream-json parser
 *                 (status, text_delta, thinking_delta, tool_use, tool_result,
 *                 usage, raw). We forward these to the UI as AgentEvent items.
 *   - 'stdout'  : plain chunks from other CLIs. We wrap them in a single
 *                 rolling 'text' event.
 *   - 'stderr'  : incidental stderr. Shown only when the process exits
 *                 non-zero (tail appended to the error message).
 */
import type { ActiveRunSummary, AgentEvent, ChatMessage } from '../types';
import type { StreamHandlers } from './anthropic';

export interface DaemonStreamHandlers extends StreamHandlers {
  onAgentEvent: (ev: AgentEvent) => void;
}

export interface DaemonStreamOptions {
  agentId: string;
  history: ChatMessage[];
  systemPrompt: string;
  signal: AbortSignal;
  handlers: DaemonStreamHandlers;
  // The active project's id. When supplied, the daemon spawns the agent
  // with cwd = the project folder so its file tools target the right
  // workspace.
  projectId?: string | null;
  // Project-relative paths the user has staged for this turn. The
  // daemon resolves them inside the project folder, validates they
  // exist, and stitches them into the user message as `@<path>` hints.
  attachments?: string[];
  // Per-CLI model + reasoning the user picked in the model menu. Both are
  // optional; the daemon validates them against the agent's declared
  // options and falls back to the CLI default when missing.
  model?: string | null;
  reasoning?: string | null;
  conversationId?: string | null;
  assistantMessageId?: string | null;
}

function buildTranscript(history: ChatMessage[]): string {
  return history
    .map((m) => `## ${m.role}\n${m.content.trim()}`)
    .join('\n\n');
}

export async function startDaemonRun({
  agentId,
  history,
  systemPrompt,
  projectId,
  attachments,
  model,
  reasoning,
  conversationId,
  assistantMessageId,
  signal,
}: Omit<DaemonStreamOptions, 'handlers'>): Promise<ActiveRunSummary | null> {
  const transcript = buildTranscript(history);
  const resp = await fetch('/api/runs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      agentId,
      systemPrompt,
      message: transcript,
      projectId: projectId ?? null,
      conversationId: conversationId ?? null,
      assistantMessageId: assistantMessageId ?? null,
      attachments: attachments ?? [],
      model: model ?? null,
      reasoning: reasoning ?? null,
    }),
    signal,
  });
  if (!resp.ok) return null;
  const json = (await resp.json()) as { run?: ActiveRunSummary | null };
  return json.run ?? null;
}

export async function lookupActiveRun(
  projectId: string,
  conversationId: string,
): Promise<ActiveRunSummary | null> {
  try {
    const resp = await fetch(
      `/api/projects/${encodeURIComponent(projectId)}/conversations/${encodeURIComponent(conversationId)}/active-run`,
    );
    if (!resp.ok) return null;
    const json = (await resp.json()) as { run?: ActiveRunSummary | null };
    return json.run ?? null;
  } catch {
    return null;
  }
}

export async function stopDaemonRun(runId: string): Promise<boolean> {
  try {
    const resp = await fetch(`/api/runs/${encodeURIComponent(runId)}/stop`, {
      method: 'POST',
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export async function subscribeToDaemonRun(
  runId: string,
  signal: AbortSignal,
  handlers: DaemonStreamHandlers,
): Promise<void> {
  let acc = '';
  let stderrBuf = '';
  let rawBuf = '';
  let exitCode: number | null = null;
  let aborted = false;

  try {
    const resp = await fetch(`/api/runs/${encodeURIComponent(runId)}/events`, {
      signal,
    });

    if (!resp.ok || !resp.body) {
      const text = await resp.text().catch(() => '');
      handlers.onError(new Error(`daemon ${resp.status}: ${text || 'no body'}`));
      return;
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.indexOf('\n\n')) !== -1) {
        const frame = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        const parsed = parseFrame(frame);
        if (!parsed) continue;

        if (parsed.event === 'stdout') {
          const chunk = String(parsed.data.chunk ?? '');
          acc += chunk;
          rawBuf = `${rawBuf}${chunk}`.slice(-2000);
          handlers.onDelta(chunk);
          handlers.onAgentEvent({ kind: 'text', text: chunk });
          continue;
        }

        if (parsed.event === 'stderr') {
          stderrBuf += parsed.data.chunk ?? '';
          continue;
        }

        if (parsed.event === 'agent') {
          const translated = translateAgentEvent(parsed.data);
          if (!translated) continue;
          if (translated.kind === 'text') {
            acc += translated.text;
            rawBuf = `${rawBuf}${translated.text}`.slice(-2000);
            handlers.onDelta(translated.text);
          }
          if (translated.kind === 'raw') {
            rawBuf = `${rawBuf}${translated.line}\n`.slice(-2000);
          }
          handlers.onAgentEvent(translated);
          continue;
        }

        if (parsed.event === 'start') {
          handlers.onAgentEvent({
            kind: 'status',
            label: 'starting',
            detail: typeof parsed.data.bin === 'string' ? parsed.data.bin : undefined,
          });
          continue;
        }

        if (parsed.event === 'error') {
          handlers.onError(new Error(String(parsed.data.message ?? 'daemon error')));
          return;
        }

        if (parsed.event === 'end') {
          exitCode = typeof parsed.data.code === 'number' ? parsed.data.code : null;
          aborted = parsed.data.aborted === true;
        }
      }
    }

    if (!aborted && exitCode !== null && exitCode !== 0) {
      const tail = stderrBuf.trim().slice(-400);
      const fallbackTail = rawBuf.trim().slice(-400);
      handlers.onError(
        new Error(
          `agent exited with code ${exitCode}${tail ? `\n${tail}` : fallbackTail ? `\n${fallbackTail}` : ''}`,
        ),
      );
      return;
    }
    handlers.onDone(acc);
  } catch (err) {
    if ((err as Error).name === 'AbortError') return;
    handlers.onError(err instanceof Error ? err : new Error(String(err)));
  }
}

export async function streamViaDaemon({
  agentId,
  history,
  systemPrompt,
  signal,
  handlers,
  projectId,
  attachments,
  model,
  reasoning,
  conversationId,
  assistantMessageId,
}: DaemonStreamOptions): Promise<void> {
  const run = await startDaemonRun({
    agentId,
    history,
    systemPrompt,
    signal,
    projectId,
    attachments,
    model,
    reasoning,
    conversationId,
    assistantMessageId,
  });
  if (!run) {
    handlers.onError(new Error('failed to start run'));
    return;
  }
  await subscribeToDaemonRun(run.runId, signal, handlers);
}

interface ParsedFrame {
  event: string;
  data: Record<string, unknown>;
}

function parseFrame(frame: string): ParsedFrame | null {
  const lines = frame.split('\n');
  let event = 'message';
  let data = '';
  for (const line of lines) {
    if (line.startsWith('event: ')) event = line.slice(7).trim();
    else if (line.startsWith('data: ')) data += line.slice(6);
  }
  try {
    return { event, data: JSON.parse(data) };
  } catch {
    return null;
  }
}

// Translate a raw `agent` SSE payload (what daemon/claude-stream.js emits)
// into the UI's AgentEvent union. Keep this liberal — unknown types just
// return null so the UI ignores them instead of rendering garbage.
function translateAgentEvent(data: Record<string, unknown>): AgentEvent | null {
  const t = data.type;
  if (t === 'status' && typeof data.label === 'string') {
    return {
      kind: 'status',
      label: data.label,
      detail:
        typeof data.model === 'string'
          ? data.model
          : typeof data.ttftMs === 'number'
            ? `first token in ${Math.round((data.ttftMs as number) / 100) / 10}s`
            : undefined,
    };
  }
  if (t === 'text_delta' && typeof data.delta === 'string') {
    return { kind: 'text', text: data.delta };
  }
  if (t === 'thinking_delta' && typeof data.delta === 'string') {
    return { kind: 'thinking', text: data.delta };
  }
  if (t === 'thinking_start') {
    return { kind: 'status', label: 'thinking' };
  }
  if (t === 'tool_use' && typeof data.id === 'string' && typeof data.name === 'string') {
    return { kind: 'tool_use', id: data.id, name: data.name, input: data.input ?? null };
  }
  if (t === 'tool_result' && typeof data.toolUseId === 'string') {
    return {
      kind: 'tool_result',
      toolUseId: data.toolUseId,
      content: String(data.content ?? ''),
      isError: Boolean(data.isError),
    };
  }
  if (t === 'usage') {
    const usage = (data.usage ?? {}) as Record<string, number>;
    return {
      kind: 'usage',
      inputTokens: usage.input_tokens,
      outputTokens: usage.output_tokens,
      costUsd: typeof data.costUsd === 'number' ? data.costUsd : undefined,
      durationMs: typeof data.durationMs === 'number' ? data.durationMs : undefined,
    };
  }
  if (t === 'raw' && typeof data.line === 'string') {
    return { kind: 'raw', line: data.line };
  }
  return null;
}

export async function saveArtifact(
  identifier: string,
  title: string,
  html: string,
): Promise<{ url: string; path: string } | null> {
  try {
    const resp = await fetch('/api/artifacts/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, title, html }),
    });
    if (!resp.ok) return null;
    return (await resp.json()) as { url: string; path: string };
  } catch {
    return null;
  }
}

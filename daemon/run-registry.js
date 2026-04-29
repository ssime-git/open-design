export function createRunRegistry() {
  const runs = new Map();
  const latestByConversation = new Map();

  function conversationKey(projectId, conversationId) {
    return `${projectId ?? ''}::${conversationId}`;
  }

  function summarize(run) {
    return {
      runId: run.runId,
      projectId: run.projectId,
      conversationId: run.conversationId,
      assistantMessageId: run.assistantMessageId,
      agentId: run.agentId,
      status: run.status,
      startedAt: run.startedAt,
      endedAt: run.endedAt,
      error: run.error,
    };
  }

  return {
    create(meta) {
      const run = {
        ...meta,
        status: 'running',
        startedAt: Date.now(),
        endedAt: null,
        error: undefined,
        abortRequested: false,
        events: [],
        listeners: new Set(),
        stop: null,
      };
      runs.set(meta.runId, run);
      latestByConversation.set(
        conversationKey(meta.projectId, meta.conversationId),
        meta.runId,
      );
      return run;
    },
    get(runId) {
      return runs.get(runId) ?? null;
    },
    getByConversation(projectId, conversationId) {
      const runId = latestByConversation.get(
        conversationKey(projectId, conversationId),
      );
      return runId ? runs.get(runId) ?? null : null;
    },
    getSummary(runId) {
      const run = runs.get(runId);
      return run ? summarize(run) : null;
    },
    getSummaryByConversation(projectId, conversationId) {
      const run = this.getByConversation(projectId, conversationId);
      return run ? summarize(run) : null;
    },
    attachStop(runId, stop) {
      const run = runs.get(runId);
      if (!run) return;
      run.stop = stop;
    },
    markAbortRequested(runId) {
      const run = runs.get(runId);
      if (!run) return;
      run.abortRequested = true;
    },
    pushEvent(runId, event, data) {
      const run = runs.get(runId);
      if (!run) return;
      run.events.push({ event, data });
      if (run.events.length > 2000) run.events.shift();
      for (const listener of run.listeners) {
        listener(event, data);
      }
    },
    subscribe(runId, listener) {
      const run = runs.get(runId);
      if (!run) return null;
      for (const item of run.events) {
        listener(item.event, item.data);
      }
      run.listeners.add(listener);
      return {
        close() {
          run.listeners.delete(listener);
        },
      };
    },
    finish(runId, patch) {
      const run = runs.get(runId);
      if (!run) return null;
      run.status = patch.status;
      run.endedAt = Date.now();
      run.error = patch.error;
      return summarize(run);
    },
    stop(runId) {
      const run = runs.get(runId);
      if (!run || !run.stop) return false;
      run.abortRequested = true;
      run.stop();
      return true;
    },
  };
}

import { ToolExecutionError } from '../runtime/errors.js';
import type { ScratchpadStep } from '../types.js';
import type { ToolHandlerMap } from './context.js';

export const scratchpadHandlers: ToolHandlerMap = {
  'scratchpad.set_plan': ({ input, sessionId, store }) => {
    const goal = String(input.goal ?? '');
    const rawSteps = Array.isArray(input.steps) ? input.steps : [];
    if (!goal || rawSteps.length === 0) {
      throw new ToolExecutionError('INVALID_INPUT', 'goal and non-empty steps array are required.');
    }
    const sp = store.getScratchpad(sessionId);
    const steps: ScratchpadStep[] = rawSteps.map((s: any, idx: number) => ({
      id: String(s?.id ?? `step_${idx + 1}`),
      title: String(s?.title ?? `Step ${idx + 1}`),
      status: 'pending',
    }));
    store.saveScratchpad(sessionId, { goal, steps, notes: sp.notes });
    return { goal, steps };
  },
  'scratchpad.update_step': ({ input, sessionId, store }) => {
    const stepId = String(input.stepId ?? '');
    const status = String(input.status ?? '');
    const allowed = new Set(['pending', 'in_progress', 'completed', 'blocked', 'skipped']);
    if (!stepId || !allowed.has(status)) {
      throw new ToolExecutionError('INVALID_INPUT', 'Valid stepId and status are required.');
    }
    const sp = store.getScratchpad(sessionId);
    const target = sp.steps.find((s) => s.id === stepId);
    if (!target) throw new ToolExecutionError('STEP_NOT_FOUND', `Step "${stepId}" not found.`);
    target.status = status as ScratchpadStep['status'];
    if (typeof input.resultSummary === 'string') target.resultSummary = input.resultSummary;
    store.saveScratchpad(sessionId, sp);
    const total = sp.steps.length || 1;
    const done = sp.steps.filter((s) => s.status === 'completed' || s.status === 'skipped').length;
    const nextPendingStep = sp.steps.find((s) => s.status === 'pending') ?? null;
    return { updated: true, progressPercent: Math.round((done / total) * 100), nextPendingStep };
  },
  'scratchpad.add_note': ({ input, sessionId, store }) => {
    const content = String(input.content ?? '');
    if (!content) throw new ToolExecutionError('INVALID_INPUT', 'content is required.');
    const sp = store.getScratchpad(sessionId);
    const note = {
      noteId: `note_${sp.notes.length + 1}`,
      tag: typeof input.tag === 'string' && input.tag ? input.tag : 'general',
      content,
      createdAt: new Date().toISOString(),
    };
    sp.notes.push(note);
    store.saveScratchpad(sessionId, sp);
    return { noteId: note.noteId, totalNotes: sp.notes.length };
  },
  'scratchpad.get_workspace': ({ input, sessionId, store }) => {
    const includeNotes = input.includeNotes !== false;
    const sp = store.getScratchpad(sessionId);
    const total = sp.steps.length;
    const done = sp.steps.filter((s) => s.status === 'completed' || s.status === 'skipped').length;
    return {
      goal: sp.goal,
      steps: sp.steps,
      notes: includeNotes ? sp.notes : [],
      progressPercent: total > 0 ? Math.round((done / total) * 100) : 0,
    };
  },
};

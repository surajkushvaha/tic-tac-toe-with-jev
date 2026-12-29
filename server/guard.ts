import type { Seat } from './types';
import { getLlmModel, getLlmAllowedModels } from './env';

const MAX_BODY_CHARS = 5_000;
const MAX_ADVICE_CHARS = 1_000;
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 60; // about six AI-vs-AI games a minute

export type MoveRequest = {
  board: Array<Seat | null>;
  seat: Seat;
  model?: string;
  hints?: boolean;
  historyAdvice?: string;
};

export function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

// Counters live in memory, so each server instance counts separately. Use a
// shared store such as Redis for a strict limit.
const hits = new Map<string, { count: number; reset: number }>();

function isRateLimited(req: Request): boolean {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
  const now = Date.now();
  if (hits.size > 5000) {
    for (const [key, hit] of hits) if (now > hit.reset) hits.delete(key);
  }
  const hit = hits.get(ip);
  if (!hit || now > hit.reset) {
    hits.set(ip, { count: 1, reset: now + WINDOW_MS });
    return false;
  }
  return ++hit.count > MAX_REQUESTS;
}

function isModelAllowed(kind: 'jev' | 'llm', model: string): boolean {
  if (kind === 'jev') return /^jev-[\w.-]{1,40}$/.test(model);
  return model === getLlmModel() || getLlmAllowedModels().includes(model);
}

/** Runs a move handler, but only for a rate-limited, well-formed request. */
export async function handleMove(
  req: Request,
  kind: 'jev' | 'llm',
  handler: (body: MoveRequest) => Promise<Response>,
): Promise<Response> {
  if (isRateLimited(req)) return json({ error: 'Too many moves. Wait a minute and try again.' }, 429);

  let body: any;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_CHARS) return json({ error: 'Request is too large.' }, 413);
    body = JSON.parse(text);
  } catch {
    return json({ error: 'Request body must be valid JSON.' }, 400);
  }

  const { board, seat, model, hints, historyAdvice } = body ?? {};
  const isBoard = Array.isArray(board) && board.length === 9 && board.every((c) => c === null || c === 'X' || c === 'O');
  if (!isBoard) return json({ error: 'Invalid board state.' }, 400);
  if (seat !== 'X' && seat !== 'O') return json({ error: 'Invalid seat.' }, 400);
  if (model && (typeof model !== 'string' || !isModelAllowed(kind, model))) {
    return json({ error: 'That model is not enabled on this server.' }, 400);
  }

  try {
    return await handler({
      board,
      seat,
      model: model || undefined,
      hints: hints !== false,
      historyAdvice: typeof historyAdvice === 'string' ? historyAdvice.slice(0, MAX_ADVICE_CHARS) : undefined,
    });
  } catch (err) {
    console.error(`[Error] /api/move/${kind}:`, err);
    return json({ error: 'Internal server error' }, 500);
  }
}

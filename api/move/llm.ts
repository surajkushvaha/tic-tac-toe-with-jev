import { handleMove } from '../../server/guard';
import { handleLlmMove } from '../../server/llm';

export function POST(req: Request) {
  return handleMove(req, 'llm', handleLlmMove);
}

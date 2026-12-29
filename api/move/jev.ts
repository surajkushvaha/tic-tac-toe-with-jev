import { handleMove } from '../../server/guard';
import { handleJevMove } from '../../server/jev';

export function POST(req: Request) {
  return handleMove(req, 'jev', handleJevMove);
}

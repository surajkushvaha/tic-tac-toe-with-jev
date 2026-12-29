import { CELL_NAMES, otherSeat, cellKind } from './types';
import { getTypesafeKey, getTypesafeEndpoint } from './env';
import { describeTactics } from './tactics';
import { json as jsonResponse, type MoveRequest } from './guard';

export async function handleJevMove(body: MoveRequest): Promise<Response> {
  const { board, seat, historyAdvice } = body;
  const model = body.model || 'jev-latest';
  const hints = body.hints;

  const key = getTypesafeKey();
  if (!key) {
    return jsonResponse({ error: 'TYPESAFE_API_KEY not configured in server .env file.' }, 500);
  }

  const legal = board.flatMap((cell, i) => cell === null ? [i] : []);
  if (legal.length === 0) {
    return jsonResponse({ error: 'No legal moves available.' }, 400);
  }

  // Build criteria for each legal move
  const criteria: Record<string, string> = {};
  for (const i of legal) {
    const tags = hints ? describeTactics(board, i, seat) : [];
    criteria[String(i)] = `${CELL_NAMES[i]} ${cellKind(i)}${tags.length ? `: ${tags.join('; ')}` : ''}`;
  }

  // Build instructions with history learning
  let instructions =
    `You are ${seat} in tic-tac-toe. You MUST play defensively to avoid losing. Choose the strongest move for ${seat} among the empty cells. ` +
    `In STRICT priority order: 1. Win now if possible; 2. BLOCK the opponent's immediate win (this is critical!); 3. Create a fork or stop the opponent's fork; ALWAYS THINK FOR FUTURE AND PLAY MOST APPROPRIATE MOVE` +
    `4. Take the centre; 5. Take a corner (preferably opposite the opponent's corner); 6. Take an edge.`;

  if (historyAdvice) {
    instructions += `\n\nLEARNING FROM PAST GAMES: ${historyAdvice}`;
  }

  const payload = {
    model,
    state: {
      game: 'tic-tac-toe',
      you: seat,
      opponent: otherSeat(seat),
      board: [0, 1, 2].map(r => [0, 1, 2].map(c => board[r * 3 + c] ?? '.')),
      empty_cells: legal,
      moves_played: 9 - legal.length,
    },
    questions: {
      move: { type: 'choice', instructions, criteria },
    },
  };

  // Call TypeSafe with retries
  const endpoint = `${getTypesafeEndpoint()}/v1/systemone`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify(payload),
    });

    if (res.ok) {
      const data = await res.json() as any;
      const answer = data?.answers?.move;
      const move = Number(answer?.choice);
      if (!legal.includes(move)) {
        console.error('[Jev] Unusable answer:', JSON.stringify(answer)?.slice(0, 200));
        return jsonResponse({ error: 'Jev returned an unusable answer.' }, 502);
      }
      console.log(`[Jev] Played ${CELL_NAMES[move]}${historyAdvice ? ' (with history context)' : ''}`);
      return jsonResponse({ move, probabilities: answer.probabilities, confidence: answer.confidence });
    }

    if ((res.status === 429 || res.status === 529) && attempt < 3) {
      await new Promise(r => setTimeout(r, 500 * 2 ** attempt));
      continue;
    }

    const text = (await res.text().catch(() => '')).slice(0, 240);
    console.error(`[Jev] TypeSafe returned ${res.status}: ${text}`);
    return jsonResponse({
      error: `TypeSafe returned ${res.status}${res.status === 401 ? ' (check TYPESAFE_API_KEY)' : ''}`,
    }, 502);
  }

  return jsonResponse({ error: 'TypeSafe request failed after retries.' }, 502);
}

import { getTypesafeKey, getLlmBase, getLlmModel, getLlmKey } from '../server/env';
import type { ServerConfig } from '../server/types';

export async function GET(req: Request) {
  const config: ServerConfig = {
    jevAvailable: !!getTypesafeKey(),
    llmAvailable: !!getLlmKey() || !!getLlmBase(),
    defaultLlmModel: getLlmModel(),
    defaultJevModel: 'jev-latest',
  };

  return new Response(JSON.stringify(config), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

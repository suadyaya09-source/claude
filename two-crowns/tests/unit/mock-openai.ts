// A local stand-in for the OpenAI Responses API, so the AI layer can be tested
// without a key or any cost. Tests script what the "model" returns.
import { createServer, type Server } from 'node:http';

export interface MockCall {
  body: any;
}
export type Script = (body: any, n: number) => { output: any[]; usage?: Partial<{ input_tokens: number; cached_tokens: number; cache_write_tokens: number; output_tokens: number; reasoning_tokens: number }> };

let seq = 0;
export const msg = (text: string) => ({ type: 'message', id: `msg_${++seq}`, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] });
export const call = (name: string, args: unknown) => ({ type: 'function_call', id: `fc_${++seq}`, call_id: `call_${seq}`, name, arguments: JSON.stringify(args), status: 'completed' });
export const hasToolOutputs = (body: any) => (body.input ?? []).some((i: any) => i.type === 'function_call_output');
export const toolOutputs = (body: any) => (body.input ?? []).filter((i: any) => i.type === 'function_call_output').map((i: any) => String(i.output));

export async function startMockOpenAI() {
  const calls: MockCall[] = [];
  let script: Script = () => ({ output: [msg('جواب تجريبي')] });
  let fail: number | null = null;
  let rejectEfforts: string[] = [];
  let rejected = 0;
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      if (req.method === 'GET' && req.url?.startsWith('/v1/models/')) {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id: req.url.split('/').pop(), object: 'model', created: 0, owned_by: 'openai' }));
        return;
      }
      if (req.method === 'POST' && req.url === '/v1/responses') {
        if (fail) {
          res.writeHead(fail, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: 'mock failure', type: 'server_error' } }));
          return;
        }
        const body = JSON.parse(raw);
        // like a model that does not offer some reasoning efforts: refused up front, nothing billed
        if (body.reasoning?.effort && rejectEfforts.includes(body.reasoning.effort)) {
          rejected++;
          res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: `Unsupported value: '${body.reasoning.effort}' is not supported with the '${body.model}' model.`, type: 'invalid_request_error', param: 'reasoning.effort', code: 'unsupported_value' } }));
          return;
        }
        calls.push({ body });
        const r = script(body, calls.length);
        const u = { input_tokens: 2000, cached_tokens: 1000, cache_write_tokens: 0, output_tokens: 300, reasoning_tokens: 50, ...r.usage };
        res.writeHead(200, { 'content-type': 'application/json' }).end(
          JSON.stringify({
            id: `resp_${calls.length}`, object: 'response', created_at: 0, status: 'completed', model: body.model, output: r.output,
            usage: { input_tokens: u.input_tokens, input_tokens_details: { cached_tokens: u.cached_tokens, cache_write_tokens: u.cache_write_tokens }, output_tokens: u.output_tokens, output_tokens_details: { reasoning_tokens: u.reasoning_tokens }, total_tokens: u.input_tokens + u.output_tokens },
          }),
        );
        return;
      }
      res.writeHead(404).end('{}');
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as any).port;
  return {
    url: `http://127.0.0.1:${port}/v1`,
    calls,
    setScript(s: Script) {
      script = s;
    },
    setFail(code: number | null) {
      fail = code;
    },
    setRejectEfforts(e: string[]) {
      rejectEfforts = e;
    },
    rejectedCount: () => rejected,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

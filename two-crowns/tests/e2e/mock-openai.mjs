// Standalone mock of the OpenAI Responses API for local browser tests (no key,
// no cost). It behaves like a cautious model: first it calls the read tools it
// is offered, then it answers from what the tools returned.
// Usage: node tests/e2e/mock-openai.mjs <port>
import { createServer } from 'node:http';

const port = Number(process.argv[2] ?? 8790);
let seq = 0;
const msg = (text) => ({ type: 'message', id: `msg_${++seq}`, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] });
const call = (name, args) => ({ type: 'function_call', id: `fc_${++seq}`, call_id: `call_${seq}`, name, arguments: JSON.stringify(args), status: 'completed' });

function answer(body) {
  const tools = (body.tools ?? []).map((t) => t.name);
  const outs = (body.input ?? []).filter((i) => i.type === 'function_call_output').map((i) => String(i.output));
  const fmt = body.text?.format?.type === 'json_schema';
  if (!outs.length && tools.includes('get_report')) return [call('get_report', { section: 'overview' }), ...(tools.includes('get_world') ? [call('get_world', { focus: null })] : [])];
  if (fmt) return [msg(JSON.stringify({ statements: [{ portfolio: 'finance', stance: 'caution', text: 'الخزينة لا تحتمل مغامرة الآن.' }, { portfolio: 'military', stance: 'urgent', text: 'يجب تحصين الحدود.' }], summary: 'انقسم المجلس بين الحذر والاستعداد.' }))];
  const facts = outs.join('\n').split('\n').filter(Boolean).slice(0, 6).map((l) => `• ${l}`).join('\n');
  return [msg(`【جواب الكاتب】\n${facts || '• لا وقائع إضافية.'}\n【توصية】\n• التروي ومراجعة الخزينة قبل أي حرب.`)];
}

createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    if (req.method === 'GET' && req.url?.startsWith('/v1/models/')) return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id: req.url.split('/').pop(), object: 'model', created: 0, owned_by: 'openai' }));
    if (req.method === 'POST' && req.url === '/v1/responses') {
      const body = JSON.parse(raw);
      const output = answer(body);
      return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id: `resp_${++seq}`, object: 'response', created_at: 0, status: 'completed', model: body.model, output, usage: { input_tokens: 3000, input_tokens_details: { cached_tokens: 1500, cache_write_tokens: 0 }, output_tokens: 250, output_tokens_details: { reasoning_tokens: 40 }, total_tokens: 3250 } }));
    }
    res.writeHead(404).end('{}');
  });
}).listen(port, '127.0.0.1', () => console.log(`mock OpenAI on :${port}`));

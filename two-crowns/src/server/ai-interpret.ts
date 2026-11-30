// Optional: when an Anthropic API key is configured, Claude can help translate
// an Arabic free-text order that the rule-based interpreter could not map.
// Claude only proposes actions; every proposal is re-validated against the
// protocol schema and dry-run against the authoritative simulation. Claude
// never decides outcomes. Without a key the game uses the rule-based parser.

import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import * as z from 'zod/v4';
import type { GameState, Seat, Action } from '../sim/types';
import { actionSchema } from './protocol';
import { applyAction } from '../sim/actions';
import { Rng } from '../sim/rng';
import { armySize } from '../sim/util';

const MODEL = process.env.CLAUDE_MODEL ?? 'claude-opus-5-5';

let client: Anthropic | null = null;
export function aiEnabled(): boolean {
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) && process.env.TWO_CROWNS_AI !== 'off';
}
function getClient(): Anthropic {
  client ??= new Anthropic();
  return client;
}

// A flat, permissive shape that Claude fills in; we convert and validate it.
const Proposed = z.object({
  actions: z.array(
    z.object({
      t: z.enum(['setTax', 'setSpending', 'setPolicy', 'loan', 'repay', 'importFood', 'buyGrain', 'releaseGrain', 'build', 'recruit', 'disband', 'move', 'stance', 'mobilize', 'drill', 'payArrears', 'appoint', 'dismiss', 'reward', 'investigate', 'imprison', 'celebrate', 'propose', 'declareWar', 'gift', 'embargo', 'envoy', 'spy', 'transfer', 'aid']),
      kind: z.string().optional(),
      rate: z.number().optional(),
      level: z.number().optional(),
      key: z.string().optional(),
      value: z.union([z.boolean(), z.string()]).optional(),
      amount: z.number().optional(),
      months: z.number().optional(),
      loanId: z.number().optional(),
      province: z.number().optional(),
      building: z.string().optional(),
      unit: z.string().optional(),
      count: z.number().optional(),
      armyId: z.number().optional(),
      target: z.number().optional(),
      stance: z.string().optional(),
      on: z.boolean().optional(),
      office: z.string().optional(),
      char: z.number().optional(),
      to: z.union([z.number(), z.string()]).optional(),
      ptype: z.string().optional(),
      goal: z.string().optional(),
      gold: z.number().optional(),
      food: z.number().optional(),
      agents: z.number().optional(),
    }),
  ),
  explanation: z.string(),
});

function context(state: GameState, seat: Seat): string {
  const fid = state.players[seat].faction;
  const f = state.factions[fid];
  const own = state.provinces.filter((p) => p.owner === fid).map((p) => `${p.id}:${p.settlement.name}/${p.name}`);
  const near = new Set<number>();
  for (const p of state.provinces) if (p.owner === fid) for (const n of p.neighbors) if (state.provinces[n].owner !== fid) near.add(n);
  const nearList = [...near].map((id) => `${id}:${state.provinces[id].settlement.name}/${state.provinces[id].name} (owner ${state.provinces[id].owner})`);
  const armies = state.armies.filter((a) => a.faction === fid).map((a) => `${a.id}:${a.name} at ${a.location} (${armySize(a)} men)`);
  const factions = state.factions.filter((x) => x.alive && x.id !== fid).map((x) => `${x.id}:${x.name}`);
  const court = state.characters.filter((c) => c.alive && c.faction === fid && c.id !== f.ruler).slice(0, 40).map((c) => `${c.id}:${c.name}${c.office ? ` (${c.office})` : ''}`);
  return [
    `Ruler seat: ${seat}; partner seat: ${seat === 'saud' ? 'lina' : 'saud'}; capital province id: ${f.capital}; treasury ${Math.round(f.treasury)} dinars.`,
    `Own provinces: ${own.join(', ')}`,
    `Neighbouring foreign provinces: ${nearList.join(', ')}`,
    `Own armies: ${armies.join(', ')}`,
    `Realms: ${factions.join(', ')}`,
    `Court: ${court.join(', ')}`,
    `Units: infantry, archers, cavalry, guards, siege, scouts. Buildings: irrigation, granary, market, caravanserai, road, walls, port, madrasa, hospital, aqueduct, barracks, workshop.`,
    `Tax kinds: land, trade, poll, nobles (rates are fractions, e.g. 0.12). Offices: finance, military, foreign, intelligence, justice, agriculture, infrastructure, welfare.`,
    `Proposal types (ptype): alliance, defensive, trade, nonaggression, peace, union, federation, jointCommand. War goals: conquest, tribute, humiliate.`,
    `For transfer/aid "to" must be the partner seat string ("saud" or "lina").`,
  ].join('\n');
}

export async function interpretWithClaude(state: GameState, seat: Seat, text: string): Promise<{ actions: Action[]; explanation: string } | null> {
  if (!aiEnabled()) return null;
  try {
    const response = await getClient().beta.messages.parse({
      model: MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: betaZodOutputFormat(Proposed) },
      system:
        'You translate a ruler\'s Arabic order in a historical strategy game into a list of game actions using only the ids given in the context. ' +
        'Never invent ids, money or outcomes. If the order asks for something no action can do (e.g. "win every war"), return no actions and explain in Arabic. ' +
        'The explanation must be one or two short sentences in Arabic describing how you interpreted the order.',
      messages: [{ role: 'user', content: `${context(state, seat)}\n\nOrder (Arabic): ${text}` }],
    });
    if (response.stop_reason === 'refusal') return null;
    const out = response.parsed_output;
    if (!out) return null;
    const fid = state.players[seat].faction;
    const actions: Action[] = [];
    for (const raw of out.actions.slice(0, 8)) {
      const parsed = actionSchema.safeParse(raw);
      if (!parsed.success) continue;
      const a = parsed.data as Action;
      // feasibility is checked by the simulation itself (dry run)
      const dry = applyAction(state, new Rng([7, 7, 7, 7]), fid, a, true);
      if (dry.ok) actions.push(a);
    }
    return { actions, explanation: out.explanation.slice(0, 400) };
  } catch (e) {
    if (e instanceof Anthropic.APIError) console.warn(`[ai] API error ${e.status}: ${e.message}`);
    else console.warn('[ai] interpretation failed', (e as Error).message);
    return null;
  }
}

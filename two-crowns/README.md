# تاجان ومصير واحد — Two Crowns, One Destiny

A two-player historical grand-strategy game for **King Saud (الملك سعود)** and
**Queen Lina (الملكة لينا)**. Each rules an independent, neighbouring kingdom in
an original Arabian-inspired world of 17+ other realms that live, scheme, trade,
fight, rebel and fall on their own. Everything the players see is in Arabic
(RTL), and the game is designed for phones first.

The game is a deterministic simulation with an authoritative server, not a
scripted story. Every headline, letter and chronicle entry describes something
the simulation actually produced. Nobody is protected: either crown can go
bankrupt, be overthrown, be captured, be driven into exile, lose its capital, or
fall for good. Both can fall in the same campaign.

| | | | |
|---|---|---|---|
| ![briefing](docs/screens/v3/home-briefing.jpg) | ![palace](docs/screens/v3/palace.jpg) | ![city](docs/screens/v3/city.jpg) | ![shared scene](docs/screens/v3/shared-scene.jpg) |
| ![lina's briefing](docs/screens/v3/lina-briefing.jpg) | ![invitation](docs/screens/v3/lina-invitation.jpg) | ![kingdom style](docs/screens/v3/kingdom-style.jpg) | ![map](docs/screens/v3/map-375.jpg) |

3.0 screenshots, taken in Chromium at 390×844 (emulated phone); more are in `docs/screens/v3`. Earlier interfaces are kept in `docs/screens/v2` and `docs/screens` for comparison.

---

## Playing: how Saud and Lina join the same campaign

> **Play now: <https://two-crowns.onrender.com>** — open it on both phones.
> It runs at **$0/month**: a Render *Free* web service (Frankfurt) for the game
> server, the client and WebSocket multiplayer, plus a Neon *Free* PostgreSQL
> database (Frankfurt) where every campaign is stored permanently. On the free
> plan the server goes to sleep after 15 minutes without players; the first
> visit after that takes up to about a minute while it wakes (the game shows
> «الخادم يستيقظ من السكون…» and reconnects by itself). Nothing is lost while it
> sleeps. Details in [Deploying](#deploying).
>
> **نصيحة للآيفون:** من Safari اضغطا «مشاركة» ثم «إضافة إلى الشاشة الرئيسية»؛ تُحفظ
> الحملة على الهاتف نفسه، فاستعملا دائمًا المتصفح أو الأيقونة نفسها.

**بالعربية**

1. يفتح الملك سعود رابط اللعبة على هاتفه ويضغط «حملة جديدة»، ويختار مقعده ومستوى الصعوبة ومدة الحملة.
2. تظهر «ردهة الحملة» ومعها رابط دعوة خاص. يرسله سعود إلى الملكة لينا (زر «نسخ الرابط» أو «مشاركة»).
3. تفتح لينا الرابط على هاتفها وتضغط «الانضمام». الرابط يعمل مرة واحدة فقط.
4. يختار كلٌّ منهما اسم مملكته وعاصمته وبيته الحاكم وفلسفة الحكم والراية، ثم «جاهز للتتويج».
5. حين يعلن الاثنان جاهزيتهما يُخلق العالم ويبدأ التتويج.
6. في كل دور (شهر، أو نصف شهر في الأزمات إن طلبا ذلك معًا) يصدر كلٌّ منهما أوامره، ثم «إنهاء الشهر». لا يتقدم الزمن إلا حين يكون الاثنان جاهزين.
7. يُحفظ كل شيء على الخادم. لإكمال الحملة لاحقًا يكفي فتح اللعبة على الهاتف نفسه واختيار الحملة من «حملاتك المحفوظة».

**In English**

1. Saud opens the game, taps **حملة جديدة** (new campaign), and picks his seat, the difficulty and the campaign length.
2. The lobby shows a private, single-use invitation link. He sends it to Lina.
3. Lina opens the link on her phone and taps **الانضمام** (join).
4. Each names their kingdom, capital and dynasty, picks a government philosophy and designs a banner, then taps **جاهز للتتويج** (ready).
5. When both are ready, the world is generated and the coronation plays.
6. Each turn (a month, or a fortnight during crises if *both* ask for it), each ruler issues orders and taps **إنهاء الشهر** (end month). Time only advances when both are ready. An auto-advance timer exists, but only runs if *both* players switch it on.
7. Everything is saved on the server. Reopen the game on the same phone and pick the campaign under **حملاتك المحفوظة** (saved campaigns).

You can also start alone (**اللعب منفردًا**, solo): the computer then rules the
other crown, and if the second player later opens the invitation link, they
take over that crown.

---

## 3.0 — عصر الملوك (the royal adventure)

3.0 is about how the game feels to play: simpler outside, deeper inside.

### How to play (two minutes)

1. **Open the game.** «الحكاية» shows today's briefing in plain Arabic. It
   covers what happened, what needs you first, and what you could do now. Tap
   any line to act on it.
2. **Give orders in your own words.** Use the field under the briefing, or the
   quill on the bottom bar. Questions never use up the month, and nothing
   happens until you approve it. For example:
   - «نادوا وزير الحرب» opens a private audience with that minister.
   - «أبي أبني مدينة على الساحل» gets a costed plan.
   - «ادفعوا رواتب الجند تلقائيًا» becomes a standing policy.
3. **Decide when it matters.** Each decision shows what is happening, why it
   matters, what the ministers recommend (they may disagree), the known risks and
   what nobody knows yet. You can always write your own answer.
4. **Meet in the shared palace («القصر»).** It holds private letters, shared
   adventures and ambitions, and the album of what you lived through together.
   Adventures are visits, journeys, hunts, festivals, summits, missions, gifts and
   ruins. Both crowns must agree to one, then each picks its own part in the scene.
5. **End the month.** The month passes when both crowns are ready, and the status
   bar shows who is ready. When nothing needs you, both crowns can agree to let
   up to six quiet months pass. The game stops at the first thing that matters.

### What is new

- **Three playing styles, per player.** المغامرة shows the story first.
  إدارة المملكة adds the key numbers, each with a tap-to-explain. الحكم المتقدم
  shows everything. The simulation and its difficulty are the same in all three.
- **Five places in the navigation:** الحكاية، العالم، الديوان، المملكة، القصر. Settings
  and notifications are in the top bar.
- **Standing royal policies:** a treasury reserve, automatic soldiers' pay,
  grain imports in a shortage, keeping works going, renewing agreements and
  reporting suspicious developments. Each has limits you set, and each runs
  through the same ledger as a hand-given order.
- **Peaceful fast-forward.** Both crowns must consent. It stops at decisions,
  wars, invitations, crises and defeats, and one crown can never move shared
  time alone.
- **Shared adventures between Saud and Lina,** with real costs and effects on
  bond, trust, prestige, loyalties, third realms and characters' memories. An
  inauguration opens by itself when a joint project is completed.
- **Historical mysteries.** Missing funds, conspiracies and leaks come from real
  culprits in the simulation. The truth is fixed when a case opens. Evidence is
  found by audit, witnesses, spies or interrogation, and accusing the wrong
  person has real consequences.
- **Generals you can trust (or not)** to lead an army on their own judgement, and
  commanders' reports in the briefing.
- **Personal and shared ambitions** in your own words, measured by the
  simulation in three milestones. There are no task lists or reward currencies.
- **Legacy:** earned titles (and justified shames) from real accomplishments, a
  legacy page, and a history book of every chapter.
- **The adventure director:** crises pace themselves, solved problems don't
  return without new cause, and peaceful months bring opportunities.
- **A visible city** drawn from the real buildings and institutions, plus
  ceremonies for completed institutions, a reusable cinematic system,
  mentoring young courtiers, and separate music, ambience, announcement and
  interface volumes.

## 2.0 — The Living World

**Royal freedom.** The decree box accepts any plausible instruction in Modern
Standard Arabic or Saudi dialect, including misspellings, and turns a creation
into a real simulated entity. That covers institutions, buildings, laws,
reforms, programmes, research, initiatives, new cities and joint projects with
the other crown. The design (what kind, what field, what it should affect) comes
from the rule reader or the AI. Every number comes from the server:

- cost, duration, monthly running cost, staff and capacity;
- effects, built from 27 bounded effect primitives with diminishing returns;
- political reactions, prerequisites and an affordability verdict;
- smaller, phased or relocated alternatives.

Nothing happens until the ruler confirms the proposal card. Once founded, an
entity is built month by month, with delays, overruns and corruption, and can
stall and be abandoned. It then runs with an efficiency that matters. It can
produce graduates who join the court as real characters, and it can decline,
collapse, be damaged in war, be sold or be closed. Unfamiliar ideas are never
rejected; impossible wishes are explained, with what can be done instead.
Questions never use up the month. Code: `src/sim/custom.ts`, `src/sim/intent.ts`
and `src/server/decree.ts`.

**A living, causal story** (`src/sim/story.ts`):

- Events carry their causes, so later consequences point back to the decision that started them.
- Story arcs follow institutions, wars, plots, promises and people, and characters keep biographies of what really happened to them.
- At the end of every month each crown receives its own chapter, built only from simulated events it is allowed to know. The AI historian can optionally retell a chapter as prose, from those facts only.
- Pending decisions are played as scenes, with «اتخاذ قرار آخر» for any free answer.
- The archive «سجل التاريخ» has search, a timeline, chapters, decisions, characters, institutions, wars and treaties, and shared moments.
- Older campaigns get chapters rebuilt from their real event log, and nothing is invented.

**The interface** has a new design system:

- colours: obsidian, gold, parchment, bronze, burgundy and emerald;
- type: IBM Plex Sans Arabic for the interface, Amiri for prose, Aref Ruqaa for display;
- numbers: tabular figures with ▲▼ changes, Arabic-Indic by default, with a Western option;
- controls: 44 px targets with pressed, focus, busy and disabled states.

It also has five sections (العرش، العالم، الديوان، المملكة، المزيد). A turn
status bar shows both crowns' readiness, the connection and month resolution,
and sits in its own space so it never covers content. The throne is now a
command centre with urgent, important, routine and opportunities lists. New
screens:

- the projects screen «المشاريع والمؤسسات الملكية»;
- story mode «حكاية العرش»;
- the archive;
- a notifications centre with unread markers;
- a court audience with portraits and speaker labels.

Settings now include text size and separate music and effects volumes.

**Safe upgrade.** Before deploying 2.0, a Neon branch was taken as a
point-in-time copy of the database (`backup-before-2-0-2026-12-01`). Save files
are upgraded in place (v3 → v4), and new tables are added without changing old
ones. On start-up, the server reads every recent campaign, upgrades it in memory
and rebuilds its story as a dry run. This writes nothing; `/api/health` reports
the counts.

## What is in the game

### The simulation (`src/sim`, about 9,000 lines of TypeScript)

The engine is pure: no DOM, no Node APIs. It is seeded and deterministic (the
same seed and the same orders always replay identically), and it is the only
authority on outcomes.

- **World**: Voronoi provinces over a jittered lattice. Elevation comes from coasts, gulfs and mountain ranges; moisture from the sea, the mountains and latitude. Rivers run downhill to the sea. There are nine terrains (valleys, plains, steppe, desert, oases, hills, mountains, marshes, sea), six climate zones, trade routes between major cities, 300–340 land provinces, and 19 realms: an empire, sultanates, kingdoms, emirates, tribal confederations, an imamate, a merchant republic and free cities. Each realm has its own ruler, culture, faith tradition, government, succession law, treasury, debts, armies, grievances, claims and internal factions. Names of places and realms are invented.
- **Fair, randomised openings**: the two crowns start as neighbours of comparable strength. Any imbalance is offset in the starting treasury and grain stores. Each campaign rolls its own opening problems: a disputed border (sometimes between Saud and Lina themselves), inherited debt with due dates, an ambitious relative with a hidden claim, a minister who may be in a foreign power's pay, an empire with a claim on your land, a dry climate zone, a contested toll route, and a fragile treaty (old tribute to the empire, or a truce about to expire).
- **Economy**: seasonal harvests driven by rain, irrigation, rivers, locusts and war damage. Food is stored per province, moves along roads, sits in state granaries, and is imported by merchants. Food prices and famine follow. Trade turnover depends on routes, ports, markets, merchant confidence, embargoes, wars and tolls. There are four taxes with collection efficiency and corruption, and seven spending lines. Expenses are paid in priority order, and when money runs out, arrears build up: unpaid soldiers, unpaid officials, buildings falling apart. Loans have interest, maturities, roll-overs and default. Debasing the coinage raises money and causes inflation. The model also tracks GDP, unemployment, poverty and inequality. **Every dinar goes through a ledger with a fixed list of legitimate sources and sinks**, and the books are checked after every turn.
- **Society**: seven population classes per province. Births, deaths, famine, disease (an SIR-like model spreading along borders and trade routes), migration, refugees, social mobility, literacy, health and prosperity all change month to month. Eight political estates each have a loyalty and an influence, and react differently to the same policy. Legitimacy, stability, provincial unrest and regional loyalty feed into revolts (peasant, noble, separatist, religious, pretender), which can succeed. A revolution in the capital topples the government.
- **Military**: six unit types, plus wounded and prisoners. Armies track training, experience, morale, equipment, supply, fatigue, loyalty, readiness, mobilisation, arrears and commander skill. Movement is shaped by terrain, roads, season and pace. Battles run in rounds and depend on terrain, river crossings, walls, season, ambushes and scouting, leadership, morale break-points, pursuit, and the fortune of the day. Smaller armies do win sometimes: from equal numbers, the attacker wins about 40% of the time; at 2:1, about 97%. Sieges involve starving garrisons and assaults. Occupation brings loot. The model also covers attrition, desertion, mutiny, naval blockades and sea battles, war score, war exhaustion, prisoner exchange, peace terms, annexation, and pacifying ungoverned land.
- **People**: 450+ persistent characters, with more born over time. Each has stats, personality, beliefs, traits, reputation, wealth, health, family, spouse, memories, an opinion of the ruler, loyalty, and sometimes a hidden secret (embezzler, foreign agent, pretender, zealot, coward, debtor). Characters age, fall ill, marry, have children and die. Plots (coups, assassinations, defections, separatism) grow out of disloyalty, ambition and opportunity. Your intelligence service may discover them, or may only pick up rumours, some of them false. Succession follows each realm's law, with regencies, disputes and dynasty changes.
- **Royal council**: eight ministries. Each minister's advice is filtered through their own competence (noisy estimates), beliefs (hawk or dove, reformer or traditionalist), greed, and secret loyalties. An embezzler reassures you; a foreign agent counsels appeasement. Ministers disagree with one another. You can appoint, dismiss, reward, investigate, imprison, exile, execute, or make promises to them, and promises you break are remembered.
- **Diplomacy**: alliances, defensive pacts, trade agreements, non-aggression, secret pacts, marriages, tributary status, loans between realms, territorial demands, embargoes, envoys, gifts, denunciations, mediation, peace negotiations, calls to arms (which allies may honour or refuse), and coalitions against expansionist powers. Opinion and trust evolve from remembered events. NPC rulers answer in personal letters.
- **Saud and Lina**: private sealed letters delivered in real time, emergency summits, shared intelligence reports, gold, grain and armies sent as transfers or as humanitarian aid, joint projects (a trade road, a border fortress, a granary network, an academy, a canal, a shipyard), a joint military command, a federation (حلف التاجين), a royal union, and an eventual marriage. Every joint step needs both players' consent. The relationship is tracked as bond, political trust, economic interdependence and diplomatic standing. Moments are generated from what happens: the first letter, rescues in a crisis, shared victories, difficult conversations after a refusal, and rare quiet moments that only appear when bond and trust are high and earned.
- **Crises**: 51 handcrafted decision templates, each with three or four options (droughts, famine, epidemics, floods, earthquakes, locusts, banking collapse, creditors, price riots, bandits, tax revolts, noble demands, accusations at court, pretenders, succession questions, unpaid soldiers, mercenaries, imperial ultimatums, border incidents, refugee waves, spies, poets, students, and more). They sit on top of the systemic crises that emerge from the simulation itself (famine, disease, revolts, mutinies, defaults, coups, wars, coalitions). Options carry real costs, uncertain outcomes and delayed consequences (for example, a province surrendered to keep the peace can invite a second demand two years later). You can always write your own answer in Arabic, and it is mapped onto a real option or refused with an explanation. NPC realms face the same templates.
- **Fog of war**: foreign armies, treasuries, stability and populations are shown as estimates, with error ranges and the age of the information. Intelligence reports carry a reliability score and can contradict each other. Hidden motives, undiscovered plots, AI plans and the RNG state never leave the server; this is covered by tests.
- **Free-text royal decrees (مرسوم)**: an Arabic parser turns orders into validated actions. It handles taxes, loans, recruitment (including number words such as «ألفي فارس»), troop movement to a named town, war, peace, treaties, gifts and transfers, buildings, grain, appointments, investigations, arrests, policies, spies and more. Each action is dry-run against the simulation first. Impossible orders are refused with an explanation («اهزم كل الممالك» is refused); partially feasible ones are clamped and explained. Plain orders the rules fully understand are handled without any AI cost. Questions, reports and complex or dialect orders go to the AI court (see [The AI court](#the-ai-court-srcserverai-openai-responses-api)) when `OPENAI_API_KEY` is set; without it, the rule-based parser handles orders and questions get a full report built from the simulation's own figures.
- **Defeat and continuation**: regency, a captive ruler, a lost capital that moves elsewhere, tributary dependence, government in exile (with a host, loyalist support, recruiting in exile, and a war to restore the throne), restoration, succession by an heir, and permanent defeat. When both crowns fall, the campaign ends with a historical account of why.
- **Difficulty**: Royal Story, Sovereign, Merciless and Iron Crown. They change event rates and severity, AI aggression and reasoning, the amount of fog, lending terms, starting debt and the number of rewinds allowed (10, 5, 2, and none on Iron Crown). NPC realms never receive resources the players can't get.

### The client (`src/client`)

React with hand-written CSS: night ink, antique gold and parchment, with Aref
Ruqaa for titles, Amiri for prose and Noto Naskh Arabic for the interface (all
bundled locally under the SIL Open Font License). It is RTL throughout, uses
Arabic-Indic numerals, and has a bottom navigation bar on phones and a side
navigation bar on desktop.

It has 16 working screens: main menu, private lobby (invitation link, kingdom
name, capital, dynasty, government philosophy, banner designer), throne
dashboard, world map, royal council, treasury and economy, military command,
diplomacy with an inbox, intelligence, population and society, cities and
construction, royal correspondence, historical chronicle (with the newspaper
«أخبار الأمصار»), crisis management, campaign settings, and the
end-of-campaign report.

- **Map**: an interactive SVG map with real shared-edge borders, rivers, terrain glyphs, trade routes, capitals and cities, armies (sizes estimated through fog), sieges, occupation hatching and rebel overlays. It supports pan and pinch-zoom, tap to inspect a province, and tap to send an army there. It has eight map modes: political, military, economy, population, relations, stability, food, and history (a time slider through past borders).
- **Cinematics**: coronations, declarations of war, victories and defeats, unions and celebrations, betrayals, deaths, the fall of a capital, the collapse of a dynasty, and restorations. Each one is drawn from a real chronicle event.
- **Sound**: original procedural sound. A drone and desert-wind bed, an oud-like plucked line in maqam Hijaz (Karplus–Strong synthesis), a frame drum, and event stingers. Nothing is sampled. Music, sound effects and motion can each be switched off.
- **PWA**: web manifest, icons, and a service worker that caches the interface shell.

### The server (`src/server`)

Node 22 with `ws`. The server is the only authority on outcomes.

- Private campaigns with six-character codes and single-use invitation keys.
- Seat tokens with 256 bits of entropy, stored only as SHA-256 hashes.
- Every message validated with zod; the simulation then checks feasibility.
- Per-room serialisation of all changes, so concurrent orders can't race.
- Idempotent orders: each order has a client-generated ID, checked against memory, the game state and a unique key in the database.
- Reconnection with backoff, plus automatic resend of unacknowledged orders.
- Debounced autosave; a snapshot every turn (pruned to the last 30 plus yearly ones).
- Campaigns are reloaded lazily after a restart.
- Versioned state migrations.
- Rewind requires both players' consent and is disabled on Iron Crown.
- Per-IP and per-connection rate limits.
- A strict Content Security Policy and security headers.
- Storage is **SQLite** (built into Node 22) by default, or **PostgreSQL** when `DATABASE_URL` is set. Both use the same versioned migrations.

### The AI court (`src/server/ai`, OpenAI Responses API)

The official `openai` SDK and the Responses API give the court a voice. The
model is **`gpt-6-luna`**. Its standard-tier prices per 1M tokens are $0.10
input, $0.01 cached input, $0.125 for prompt-cache writes ($0.25 for 12-hour
writes, which the game doesn't request), and $0.50 output. These figures come
from third-party price trackers, because OpenAI's own pricing page couldn't be
reached from the build environment. Check them at
<https://openai.com/api/pricing/> and edit `MODELS` in `src/server/ai/budget.ts`
if they differ.

The game moved off `gpt-5-mini` and `gpt-5-nano` because OpenAI retires them on
11 December 2026; both are now refused. `gpt-6-luna` accepts the reasoning
efforts none, low, medium, high and xhigh. The game uses `none` for
conversations and `low` for reports, orders and the council. If a future model
rejects an optional parameter, the engine learns that and retries; OpenAI
refuses such a request up front and doesn't bill it. A model that isn't on the
price list is refused, and the model is never upgraded automatically.

The production checks of Arabic and Saudi-dialect comprehension, tool calling
and structured outputs are under [Tests](#tests-and-their-actual-results).

Where it appears in the game:

| Where | What |
|---|---|
| Royal decree box (and the "kingdom report" and "world report" buttons) | Questions get detailed reports, for example «معرفة أوضاع العالم وإعطائي تقارير لأحداث المملكة». Orders, including complex ones, become proposed orders. Follow-up questions continue the conversation. |
| Character sheet → «تحدّث معه» | Private conversations with ministers, commanders and courtiers. |
| Foreign realm / ruler → «مخاطبة … عبر السفير» | Conversations and negotiations with foreign monarchs. |
| Council → «اجتماع طارئ للمجلس» | Minutes of an emergency council: one statement per minister, then a summary. |
| Letters → «المجلس المشترك» | The shared Saud–Lina meeting, with a neutral secretary that both crowns read. |
| Chronicle → «رواية المؤرخ» | A literary chapter about the latest events, cached per month. |
| Settings → «الذكاء الاصطناعي» | Model, connection status, tokens, actual and reserved costs, and the monthly limit (changing them needs `AI_ADMIN_CODE`). |

Guarantees, enforced in code:

- **The simulation decides everything.** The model reads only through tools
  built on the asking crown's fog-of-war view (`buildView`). It cannot change
  the game. Orders it suggests go through `propose_orders`: they are checked
  against the protocol schema, dry-run by the simulation, and shown with a
  confirm button. Nothing is queued until the ruler confirms, and nothing
  happens before the month resolves. Informational requests never use up the
  month.
- **Characters have their own minds.** Each character's disposition comes from
  their real loyalty, opinion of the ruler, personality, beliefs and memories.
  A minister's view is the simulation's own council advice, which can be biased
  or wrong. A foreign monarch's leanings come from the simulation's own
  proposal evaluation (`evaluateProposal`). Characters can disagree, bargain,
  refuse or mislead. Hidden facts are passed only as behaviour, for example
  "evasive about money", never as content such as "embezzler", a hidden plan,
  or a realm's true treasury. An agreement exists only after a formal proposal
  that the simulation accepts. The other human crown can never be impersonated.
- **Privacy.** Conversation threads are stored per room, per seat and per
  persona. A seat can only load its own threads, plus the shared summit thread.
  The summit describes each realm only as the other crown already sees it.
- **Memory.** Threads and character memories are kept in PostgreSQL in
  `ai_threads`. The model keeps notes with a `remember` tool, and they are fed
  back into later conversations.
- **Cost.** The rulebook and tools form an identical prefix on every call, so
  OpenAI's prompt cache can hit; `prompt_cache_key` is also set per persona.
  Context is compressed: compact digests, only the last 6 messages, and the
  model fetches details through tools. Answers are concise
  (`verbosity: low`), with caps on output tokens and tool rounds and minimal or
  low reasoning effort. Identical requests are deduplicated, and a repeated
  question on the same game day is served from the thread. Each seat is
  rate-limited. `store: false` is set on every call.
- **Monthly budget**, $1 by default (`AI_MONTHLY_BUDGET_USD`). Before every API
  call the server reserves that call's worst case: the estimated input plus the
  full output allowance. If what's already spent, plus everything still in
  flight, plus this reservation would exceed the limit, the call is refused and
  never sent. After each call the real token counts are priced and added to
  `ai_usage` in the database, so spending survives restarts.
- **Fallback.** With no key, AI disabled, the budget reached, the API failing or
  the rate limit hit, every place still answers from the simulation's own
  records. The decree box returns a full Arabic report built from the same
  view. Gameplay never depends on the AI.

---

## Running it locally

Requires Node ≥ 22.13.

```bash
cd two-crowns
npm install
npm run build          # client -> dist/, server + batch runner -> dist-server/
npm start              # http://localhost:8787  (SQLITE_FILE=./data/two-crowns.sqlite)
```

For two phones on the same Wi-Fi, open `http://<computer-LAN-IP>:8787` on both.
Development mode with hot reload: `npm run dev` (Vite on :5173, proxied to the
server on :8787).

Environment variables:

| variable | default | meaning |
|---|---|---|
| `PORT` | `8787` | HTTP and WebSocket port |
| `SQLITE_FILE` | `./data/two-crowns.sqlite` | SQLite database file |
| `DATABASE_URL` | unset | use PostgreSQL instead of SQLite |
| `STATIC_DIR` | `./dist` | built client |
| `OPENAI_API_KEY` | unset | enables the AI court (OpenAI Responses API) |
| `OPENAI_MODEL` | `gpt-6-luna` | must be on the server's price list (`MODELS`); anything else disables the AI rather than guessing a price |
| `AI_MONTHLY_BUDGET_USD` | `1` | hard monthly spending limit, enforced before every request |
| `AI_ADMIN_CODE` | unset | lets the AI settings page change the limit, model or on/off switch |
| `AI_BUDGET_CEILING_USD` | `20` | the highest limit the settings page may set |
| `AI_RATE_PER_MIN` / `AI_RATE_PER_DAY` | `6` / `150` | AI requests per seat |
| `TWO_CROWNS_AI` | unset | set to `off` to disable AI help even when a key is present |

## Deploying

The game is one long-running Node process that serves both the client and the
WebSocket channel, so it needs a host that supports WebSockets and a
persistent disk (or PostgreSQL). GitHub Pages cannot host it.

### The live deployment ($0/month)

| Part | Service | Plan | Where |
|---|---|---|---|
| Game server, client, WebSockets | Render web service `two-crowns` (Docker, this folder) | Free | Frankfurt |
| Campaign storage | Neon PostgreSQL 17, project `two-crowns` | Free (0.25 CU, scale to zero) | AWS eu-central-1 (Frankfurt) |

URL: <https://two-crowns.onrender.com>. HTTPS is provided by Render. The
server and the database sit in the same city, and Frankfurt is the closest
region of both providers to the Gulf.

Service settings (also in `render.yaml`): `DATABASE_URL` (the Neon connection
string, stored as a secret on Render), `SAVE_DEBOUNCE_MS=1000`,
`PG_POOL_MAX=4`, `NODE_OPTIONS=--max-old-space-size=384`, health check
`/api/health`, one instance, auto-deploy off. To ship a new version: push to
the branch, then **Manual Deploy → Deploy latest commit** in the Render
dashboard. Render's own free PostgreSQL is deliberately not used because it
is deleted after 30 days.

How the code copes with free hosting:

- **Secure database connection**: TLS with full certificate and host-name
  verification (`sslmode=verify-full`). SCRAM channel binding is used when the
  URL asks for it.
- **Database that sleeps**: Neon suspends after 5 idle minutes and closes every
  connection. The pool handles closed connections without crashing, and
  queries that fail because the connection dropped are retried with backoff
  (orders stay de-duplicated even then). Start-up waits up to about two minutes
  for the database. Idle connections close after 20 s so the database can
  actually go to sleep, which saves free compute hours.
- **Server that sleeps**: Render stops the server after 15 minutes without
  traffic and sends SIGTERM first; every campaign is saved before exit (and
  within one second of every change anyway). The next visit wakes it in about
  a minute.
- **Phones**: the client reconnects automatically with backoff and never gives
  up. It reconnects at once when the phone returns to the app or switches
  network, detects dead "half-open" sockets, re-sends unacknowledged orders and
  letters (the server de-duplicates them), retries room creation and joining
  while the server wakes, and pings the server as soon as the app opens.
- **Free-tier budget**: a full 40-year campaign stores about 35 MB (the last 30
  turns plus one snapshot per year, gzip-compressed, about 0.2–0.7 MB each), so
  Neon's 0.5 GB holds many campaigns. The database runs only while someone is
  playing (0.25 CU, so 100 CU-hours ≈ 400 hours of play a month). One
  always-on Render service fits in the 750 free instance hours a month.

Known effects of the free plan: the first open after a quiet period is slow,
as described above. A deploy or restart briefly (about one second) runs the
old and the new server side by side, so deploy when nobody is in the middle of
a turn.

### Other hosts

- **Docker** (any host): `docker build -t two-crowns . && docker run -p 8080:8080 -v tc-data:/data two-crowns`
- **Render** from scratch: create a Blueprint from `two-crowns/render.yaml` (Free plan), then paste a PostgreSQL connection string, for example Neon's, into `DATABASE_URL`. Optionally add `OPENAI_API_KEY` (and `AI_ADMIN_CODE`).
- **Railway** (PostgreSQL, paid plan): from `two-crowns/`, run `railway init`, then `railway add --database postgres`, then `railway add --service web --variables 'DATABASE_URL=${{Postgres.DATABASE_URL}}'`, then `railway up --service web`, then `railway domain --service web`. `railway.json` sets the Dockerfile build, one replica and the `/api/health` check.
- **Fly.io**: run `fly launch --no-deploy --copy-config`, then `fly volumes create tc_data --size 1`, then `fly deploy` (config in `fly.toml`).

Keep a single instance when using SQLite. With PostgreSQL, rooms are still
held in memory by the process that serves them, so keep one instance per
database for now.

---

## Tests and their actual results

Every number below was measured in this repository; nothing is estimated.

### 3.0 results (2 December 2026)

| Check | Result |
|---|---|
| Unit and integration tests (`npm test`) | 154 passed in 18 files (3 PostgreSQL tests in a 19th file pass with `npm run test:pg`) |
| New 3.0 suites | shared adventures 15, mysteries 12, generals 10, ambitions 5, legacy 6, director 5, city model 6, core loop 12, fast-forward consent (server) 1 |
| Two-phone E2E, production, with a real server restart | 70/70: both briefings, a shared adventure from a plain-words invitation to its outcome in the album, joint creation, story, network loss and return, restart and recovery |
| The brief's plain-Arabic requests, production (real model) | 12/12 meaningful answers, no month spent; 10 AI requests, $0.0027 |
| Same requests with the AI switched off (rules only) | 12/12 meaningful answers (before a fix found by this test: 8/12) |
| Visual review, 18 screens + 3 playing styles, 5 widths | 0 horizontal overflows, 0 page errors |
| Stored campaigns after the upgrade (start-up self-check, read-only) | 23/23 load cleanly, 0 failed: 21 upgraded from older saves to v5 in memory, including N2QC7E (turn 6); 2 created on 3.0 |
| Adventure director, 6 seeds × 120 months, director off → on | new crises per crown-month 35.3% → 28.4%; opportunity or personal moments 9.4% → 14.0%; same matter again within a year 104 → 49 (record: `docs/test-results/director-3.0.json`) |
| Automated browser playtest (emulated iPhone, scripted agent — not a person) | first meaningful decision in about 2 s after the 4-card introduction (8 taps including the intro); end month 1 tap; summon a minister 5; design and seal a creation 5; city 2; palace 2; standing policy 3 |
| Simulated playthroughs (scripted bots, 10 scenarios) | 0 invariant errors; every decision within a session distinct; briefing averages 40–65 words |

These are measurements by automated agents and scripted players. They say
nothing about how enjoyable the game feels to a person; no human playtest has
been run. Phones were emulated in Chromium, not physical iPhones.

### 2.0 results (1 December 2026)

| Check | Result |
|---|---|
| Unit and integration tests (`npm test`) | 82 passed in 10 files. The 3 PostgreSQL tests in an 11th file pass with `npm run test:pg` |
| 2.0 security tests (`tests/unit/security2.test.ts`) | 7/7: approval only by the invited crown and only once; no managing another crown's creation; client prices ignored; malformed designs rejected; markup stripped; a duplicate founding paid once |
| 1,026-instruction corpus, rule reader without AI (`tests/unit/corpus.test.ts`) | 0 generic rejections; 780/780 creations valid; 690 with the expected field |
| Visual review (`tests/e2e/screens.mjs`), 5 widths (375, 390, 430, 768, 1440 px) | 0 horizontal overflows, 0 page errors |
| Two-phone E2E, local | 49/50. The failure was a bug in the test (it compared against a stale date), fixed and then confirmed by the production runs below |
| Two-phone E2E, production, with a real server restart | 58/59 on the first run: the failure was a timing bug in the test (it read Lina's bar before the update arrived); 50/50 on the second run after the fix, without the restart step |
| Real model on production (`tests/e2e/ai-2-0.mjs`, gpt-6-luna) | 18/18: the brief's six instructions, an unfamiliar idea, an impossible wish, free variants, chapter prose, cached re-read. 20 requests, $0.0067 |
| Stored campaigns after the upgrade (start-up self-check) | 16/16 existing campaigns (all save v3, including N2QC7E) upgraded in memory and their story rebuilt, with 0 failures |

The two-phone tests use Chromium with iPhone 13 and Pixel 7 profiles. They are
emulated phones, not physical iPhones, and Safari/WebKit was not available here.

```bash
npm run typecheck      # TypeScript, strict
npm test               # unit + integration (vitest)
npm run test:pg        # PostgreSQL store (needs a local database)
npm run e2e -- http://127.0.0.1:8787   # two-phone browser test (Playwright/Chromium)
npm run sim:batch -- --n 10000 --out tests/out/batch-10000
```

**1.x unit and integration tests** (still part of the 82 above): 54 tests in 7 files, all passing (the 3
PostgreSQL tests run when `TEST_DATABASE_URL` is set). They cover:

- Deterministic replay from the same seed.
- World validity across seeds.
- 60 months of ledger and census consistency under reckless strategies.
- Rejection of invalid money sources.
- NPCs acting on their own.
- Ageing and death.
- Battle odds: numbers matter but don't decide everything, and defended terrain lets the smaller side win.
- Casualty accounting.
- Capacity limits on orders.
- One crown being unable to command the other's armies.
- Consent for joint agreements.
- Dry runs never changing the world.
- Fog of war: no secrets, plots, AI plans, RNG state or hidden decision payloads sent to a player.
- Intelligence error shrinking as the network grows.
- Arabic command parsing, and mapping custom crisis answers onto options.
- Exile and restoration, permanent defeat, and both crowns falling.
- Save round-trips and migrations from older versions.
- Server: single-use invitations, rejection of bad tokens, duplicate orders applied once, refusal of commands against the other crown's army, schema rejection, simultaneous turn resolution, private order results, path traversal, security headers, payload limits, and recovery after a restart.
- Unreliable database connections: verified-TLS settings, which errors are retried, retry limits, and an order whose reply was lost not being mistaken for a duplicate.

**PostgreSQL store** (`tests/unit/pg.test.ts`): passing against a local
PostgreSQL 16 instance. It covers migrations, rooms, snapshots, pruning, order
de-duplication and the map geometry. It also terminates every database
connection mid-session, as a serverless database does when it sleeps, and
checks that saving, loading and order logging carry on.

**Browser end-to-end** (`tests/e2e/run-e2e.mjs`): two emulated phones
(Chromium with iPhone 13 and Pixel 7 profiles; this is not real Safari). Saud
creates a campaign, Lina joins through the invitation link, both customise and
crown, and the coronation cinematic plays. It then checks:

- Every screen visited on a 390 px viewport with no horizontal scrolling.
- The map opens a province when tapped.
- A letter is delivered in real time.
- An Arabic decree becomes queued orders.
- Saud waits for Lina, and then the turn resolves for both.
- Saud's proposal reaches Lina's inbox.
- The campaign resumes after a page reload.
- With `E2E_RESTART_CMD`, the server is restarted mid-campaign while both
  phones stay open. Both must reconnect by themselves, keep the same date and
  the earlier letter, exchange a new letter in real time, and resolve another
  turn together.
- No page errors occur.

Results:

| Run | Database | Checks |
|---|---|---|
| Local (before deployment work) | SQLite | 30/30 (`docs/test-results/e2e-results-sqlite.json`) |
| Local (before deployment work) | PostgreSQL 16 | 30/30 (`docs/test-results/e2e-results-postgres.json`) |
| Local, with a server restart | PostgreSQL 16 | 39/39 |
| **Production** <https://two-crowns.onrender.com>, with a real Render service restart | Neon (Frankfurt) | **39/39** (`docs/test-results/e2e-results-production.json`) |

The first production run scored 38/39. The failing check read the "waiting for
Lina" button 300 ms after the tap, before the server's reply had crossed the
internet; the turn then resolved for both players. The test now waits for the
reply, and the run on the final build passed 39/39.

**Sleep and wake on production** (`tests/e2e/cold-start.mjs`): two phones
(iPhone 13 and iPhone 14 Pro Max profiles) set up a campaign, exchange a letter
and play a turn. Both are then closed, keeping only what a phone keeps (cookies
and local storage), and the site gets no traffic for a while. Afterwards both
phones reopen the game, resume the saved campaign, find the letter and play
another turn.

- Run 1, 17.6 idle minutes: **5/5 passed**
  (`docs/test-results/sleep-wake-production-run1.json`). Neon had suspended the
  database (`suspended_at` 09:59:31, six minutes after the last query), so this
  run verified resuming from a sleeping database. Render had **not** put the
  web server to sleep yet: same process, and the first page load took 1.7 s.
  The server-restart path is covered by the restart test above.
- Run 2, 30.1 idle minutes: **5/5 passed**
  (`docs/test-results/sleep-wake-production-run2.json`). This time Render had
  put the server to sleep: a new process (boot id changed, uptime 18 s)
  answered, and the first page load took **18.0 s** while it woke. Neon was
  suspended as well. Both phones resumed the campaign at the saved date with the
  letter, and the next turn resolved.

**AI court** (OpenAI). The code paths are tested against a mock of the
Responses API, so no key and no cost are needed:

- `tests/unit/ai.test.ts`, 18 tests, all passing. They check:
  - The decree «معرفة أوضاع العالم وإعطائي تقارير لأحداث المملكة» is answered
    from tool calls with the realm's real treasury figure, queues no orders and
    leaves the month unchanged.
  - Proposed orders are validated by the simulation and queued only after
    confirmation.
  - The budget refuses a call before sending it, and usage and cost are recorded
    exactly.
  - A character's secret never reaches the prompt, only a behavioural cue does.
  - Memory persists across conversations, and threads are private per seat.
  - The other crown's private orders never appear in a prompt.
  - A monarch gets the simulation's leanings but not exact figures, and can only
    invite formal offers to their own realm.
  - Council minutes use a JSON schema, the historian's chapter is cached, and
    the summit thread is shared.
  - Duplicate requests make one API call, and an API failure falls back to the
    simulation's report.
  - An unknown model is refused, never upgraded.
  - The PostgreSQL usage ledger is atomic.
- `tests/e2e/ai-e2e.mjs`, two phones in the browser, checks the decree report,
  a follow-up, a minister, the emergency council, a foreign monarch, the shared
  meeting, the historian, the settings page and the budget.
  - Local, against the mock: **13/13** (`docs/test-results/ai-e2e-local-mock.json`).
  - Production, without an OpenAI key: **12/12**
    (`docs/test-results/ai-e2e-production-no-key.json`). Every feature falls
    back to the simulation's own records. The decree question got a
    6,072-character report. The follow-up box is hidden by design when no AI is
    available.
- The original two-phone test with a real service restart, run on production
  after the AI upgrade: **39/39**
  (`docs/test-results/e2e-results-production-ai-build.json`).
- A campaign created before the upgrade (code N2QC7E) resumed on both phones
  with its letter, and its next turn resolved. Migration v3 only adds tables.

**Real model on production** (`gpt-6-luna`, run 1 December 2026, using your
OpenAI key and counted against the $1 limit):

- `tests/e2e/ai-capability.mjs` checks the real model over the game's own
  WebSocket and saves full transcripts. Result: **19/19**
  (`docs/test-results/ai-capability-production-gpt-6-luna.json`). It checks:
  - The decree «معرفة أوضاع العالم وإعطائي تقارير لأحداث المملكة» gets a
    1,208-character Arabic report. It names 6 real realms, and every figure it
    states next to them matches the game.
  - Saudi dialect: «وش عندنا فلوس بالخزينة الحين؟ وكم شهر يكفينا الأكل؟» gets
    the exact treasury and food months.
  - Tool calling: «ابيك ترفع خراج الأرض لين ١١٪» becomes a validated setTax
    land 0.11 proposal. «خفف الحمل على الفلاحين شوي، وزيد الصرف على التعليم
    لأعلى مستوى» becomes land tax 9% plus education spending 2. Nothing is
    queued without confirmation.
  - Structured outputs: the emergency council's strict JSON schema returns 8
    statements with differing stances.
  - Negotiation: a foreign monarch bargains in Arabic, and can only invite
    formal offers to his own realm.
  - Fog of war: Lina's private 13.7% tax order never reaches Saud's answers.
  - Memory: a minister remembers a promised 1,000-dinar reward in a later
    conversation.
  - The run had no API errors and no budget refusals. A full run costs about
    **$0.004** for 17–21 API calls, and 60–67% of input tokens come from the
    prompt cache.
- `tests/e2e/ai-e2e.mjs`, two phones in the browser: **13/13**
  (`docs/test-results/ai-e2e-production-gpt-6-luna.json`). It covers the decree
  report, a follow-up, a minister, the emergency council, a foreign monarch, the
  shared meeting, the historian and the settings page. It made 13 API calls for
  $0.0041 and produced no page errors.
- The original two-phone gameplay test, with a real service restart, on the
  same build: **39/39** (`docs/test-results/e2e-results-production-gpt-6-luna.json`).
  The campaign created before the AI upgrades (N2QC7E) resumed again on both
  phones and played a turn.
- Earlier real runs found three problems, and all were fixed before the final
  runs above:
  - Estimate margins were shown as "± 3,300%" (a unit error in the digest).
  - A realm's treaty with a third party was reported as a treaty with us.
  - The model spent its last round reading reports and then couldn't prepare
    the orders. The last round now offers the order tool.

All AI test runs together cost $0.028 in December, against the $1 limit.


**Docker**: the image builds, the container starts, `/api/health` responds,
and it serves the client and creates campaigns.

**10,000-campaign batch**: see [the batch report](#batch-simulation-10000-campaigns) below.

<!-- BATCH-RESULTS -->
### Batch simulation: 10,000 campaigns

Raw per-campaign results: `docs/test-results/batch-10000-campaigns.jsonl.gz`; aggregate: `docs/test-results/batch-10000-summary.json`.

Each campaign is a complete headless game. Both crowns are played by bots with one of ten strategies (adaptive, aggressive, peaceful, extreme taxation, reckless borrowing, military neglect, diplomatic isolation, mutual cooperation, hostility towards the other crown, irrational). Campaigns use a different seed each, all four difficulties, and lengths from 2 to 30 years. "Survived" means the crown still rules at the end (not fallen, not in exile). "Thriving" means it survived, holds at least as many provinces as at the start, and its stability is 50 or more.

Run on commit `fecc7b4`. Since then the simulation rules (`src/sim`) are unchanged; the only edit there is Arabic grammar in the narrative text (`narrative.ts`). 10,000 campaigns, 74,751 simulated years, 897,011 turns, 4,427 s on 4 worker threads (19.7 ms per turn for the whole 19-realm world).

**What the numbers say**

- **The books always balance.** No campaign recorded a single violation of the treasury ledger, the demographic accounting (births, deaths, battle losses, migration), or the value ranges. No campaign crashed.
- **Judgement matters, but nothing guarantees survival.** Adaptive rulers kept their crowns in 91.0% of campaigns. Rulers who acted irrationally kept theirs in 55.5%, and only 7.9% thrived. Extreme taxation is survivable in the short run (83.3%) but ruinous: only 15.4% thrived, and the population fell to 58% of its starting level. Reckless borrowers defaulted in 27.7% of campaigns.
- **Time is dangerous.** Over 2 years, 99.5% of crowns survive; over 20 to 30 years, only 60–63% do, even with sensible play. Most falls come from inside the realm (coups and revolutions leading to exile), which matches the stated goal of no plot armour.
- **Difficulty bites.** Adaptive rulers thrived in 82.6% of Royal Story campaigns and in 74.7% of Iron Crown campaigns.
- **The world lives without the players.** On average, NPC realms annexed or conquered about 11.5 provinces per campaign and lost about 2.2. 14.8% of campaigns saw at least one original realm destroyed, and usurper regimes appeared in some. Of the 947,335 battles whose records were kept (973,269 were fought), the smaller army won 13.1%.
- **Both crowns fell in the same campaign 3.4% of the time.**

#### Checks
- PASS — no invariant violations (money, population, ranges)
- PASS — no campaign crashed
- PASS — adaptive rulers survive more often than irrational ones
- PASS — adaptive rulers survive more often than reckless borrowers
- PASS — adaptive rulers survive more often than extreme taxers
- PASS — reckless play can cause genuine collapse (irrational collapse > 0)
- PASS — intelligent play does not guarantee survival (adaptive survival < 100%)
- PASS — no single strategy guarantees thriving
- PASS — NPC realms can be destroyed
- PASS — NPC realms can expand
- PASS — smaller armies sometimes win battles
- PASS — both crowns can fall in the same campaign

#### By ruler strategy (per crown)

| strategy | n | survived % | thriving % | collapsed % | defaulted % | provinces end/start | pop end/start | coup % | exiled % |
|---|---|---|---|---|---|---|---|---|---|
| adaptive | 2800 | 91 | 77.8 | 9 | 5.5 | 1.26 | 0.94 | 8.8 | 8.9 |
| aggressive | 1900 | 91.4 | 75.4 | 8.6 | 12.8 | 1.39 | 0.96 | 8.8 | 8.8 |
| peaceful | 1900 | 91.3 | 78.2 | 8.7 | 4.5 | 1.13 | 0.91 | 8.7 | 8.7 |
| extremeTax | 1900 | 83.3 | 15.4 | 16.7 | 10.3 | 0.92 | 0.58 | 16.5 | 16.6 |
| borrowing | 1900 | 90.4 | 68.7 | 9.6 | 27.7 | 1.26 | 0.94 | 9.5 | 9.6 |
| neglectMilitary | 1900 | 89.6 | 74.4 | 10.4 | 3.6 | 1.09 | 0.89 | 10.3 | 10.4 |
| isolation | 1900 | 89.7 | 72.1 | 10.3 | 7.5 | 1.21 | 0.91 | 9.6 | 9.9 |
| cooperation | 2900 | 91 | 79.1 | 9 | 4.6 | 1.27 | 0.94 | 9 | 9 |
| conflict | 1000 | 90.5 | 75.9 | 9.5 | 6.3 | 1.36 | 0.97 | 9.3 | 9.5 |
| irrational | 1900 | 55.5 | 7.9 | 44.5 | 55.1 | 0.48 | 0.43 | 43.5 | 43.7 |

#### By difficulty

| difficulty | campaigns | adaptive survival % | adaptive thriving % | all crowns survival % |
|---|---|---|---|---|
| story | 2503 | 93.4 | 82.6 | 89.6 |
| sovereign | 2499 | 91 | 78.1 | 86.8 |
| merciless | 2499 | 89 | 75.3 | 85.4 |
| iron | 2499 | 90.2 | 74.7 | 84.7 |

#### By campaign length

| years | crowns | survival % |
|---|---|---|
| 2 | 2996 | 99.5 |
| 3 | 4008 | 98.4 |
| 5 | 4998 | 90.1 |
| 8 | 3596 | 80.3 |
| 12 | 2194 | 74.3 |
| 20 | 1402 | 63.3 |
| 30 | 806 | 60.4 |

#### World

```json
{
  "npc": {
    "meanDestroyedPerCampaign": 0.16,
    "campaignsWithNpcDestroyed": 14.8,
    "meanGrew": 11.53,
    "meanShrank": 2.17,
    "meanRegimesSpawned": 0.29
  },
  "battles": {
    "total": 947335,
    "smallerSideWon": 124015
  },
  "events": {
    "battles": 973269,
    "wars": 64117,
    "rulersDied": 58656,
    "coups": 12561,
    "revolts": 326084,
    "famines": 228796,
    "epidemics": 133134,
    "defaults": 86717,
    "factionsDestroyed": 2548
  },
  "bothCrownsFellPct": 3.4,
  "invariantViolations": 0
}
```
<!-- /BATCH-RESULTS -->

---

## Known limitations

- **Free hosting sleeps.** After 15 quiet minutes the server sleeps, and the next visit takes up to about a minute to wake it. Campaigns are not affected.
- **Phones were emulated** in tests (Chromium with iPhone profiles). Real Safari on real iPhones has not been tested by an automated run.
- **Deploys briefly overlap** two server processes, for about a second. Deploy when nobody is mid-turn.
- **51 handcrafted crisis templates**, not hundreds. Along with the systemic crises and about 100 narrated event types, they produce varied campaigns, but the long tail of rare events is thinner than intended.
- **The chronicle's narrative is template-based.** Arabic text is written by hand and filled in from simulation data. The AI historian writes an optional extra chapter on request, from the same recorded events.
- **AI answers depend on the model.** They are grounded in tool data and cannot change the game, but wording, judgement and the occasional misreading of a question are the model's. The court's rules forbid inventing figures; the simulation still validates every order.
- **NPC AI** reasons with the same information limits and the same constraints as the players. It is competent but not deep: it does not plan long multi-front campaigns or complex diplomatic intrigue.
- **Naval warfare is abstract**: fleets blockade and fight, and armies can cross water by sea, but there are no individually moved fleets.
- **2.0 creations**: the AI rulers of the other realms do not found institutions of their own; merging two institutions into one is not implemented (close one and expand the other); effects are drawn from 27 bounded primitives, so a creation's character comes from its kind, field, scale, place and people rather than from free-form rules.
- **Numerals in AI and server text** are converted for display when the Western option is chosen; text the player is typing is left as typed.
- **2.0 creations**: the AI rulers of the other realms do not found institutions of their own; merging two institutions into one is not implemented (close one and expand the other); effects are drawn from 27 bounded primitives, so a creation's character comes from its kind, field, scale, place and people rather than from free-form rules.
- **Numerals in AI and server text** are converted for display when the Western option is chosen; text the player is typing is left as typed.
- **Players are authenticated by seat tokens** stored on the device that joined. There are no accounts. Losing the browser storage means losing access to that seat (the creator's device also keeps the invitation key).
- **The server is single-process.** Rooms live in memory while active and are reloaded from storage on demand.
- **Balance** was tuned using the batch results. Every check in the 10,000-campaign batch passed, but human players behave differently from bots, and more tuning will follow real play.


## Written shared-adventure orders (development)

The persistent **اكتب** button opens the free-text decree composer. Invitations and shared scenes now also have a context-bound written decision composer. Exact Arabic scene choices work without AI; open-ended requests use the existing budget-limited AI tools. Only validated proposals appear for confirmation, and no scene result is invented. A new confirmed choice replaces the earlier queued choice; the other crown sees only readiness, not the choice. Shared adventures still resolve through the existing monthly simulation. New tests are in `tests/unit/activities.test.ts`.

Written crisis responses also use the same composer: exact labels are handled locally, other text can be interpreted by the existing AI under the same budget, and the no-AI path supplies transparent approximate choices and separate project/order proposals. The server checks decision ownership and option identifiers, preserves the player's own text, and never sends hidden decision payloads to the model. A selected crisis outcome still uses the authoritative crisis mechanics.

## Royal heraldry

The new heraldry editor is available in the campaign lobby and in Settings for existing campaigns. It offers 18 symbols, 9 patterns, six presets, curated palettes and arbitrary validated hex colours. The same emblem is rendered as a unique SVG shield or woven standard; the shared palace shows both standards and diplomacy displays other realms' flags. Each authenticated crown may change only its own emblem. The update is persisted before broadcasting and does not advance time, change resources, or alter map ownership. Existing emblem values remain valid, with no database migration required.

### Broad royal goals and malformed model output

The decree composer recognizes broad diplomatic goals in Arabic, including «زيادة العلاقات مع الملكة لينا», and presents real, independently selectable actions. Safe field aliases and known realm names are normalized; schema errors identify missing fields for repair, and valid local proposals survive invalid model output. No outcome is guaranteed and no order executes without confirmation.

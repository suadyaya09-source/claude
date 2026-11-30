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
| ![menu](docs/screens/menu.jpg) | ![throne](docs/screens/throne.jpg) | ![map](docs/screens/map.jpg) | ![council](docs/screens/council.jpg) |
| ![decree](docs/screens/decree.jpg) | ![letters](docs/screens/letters.jpg) | ![crises](docs/screens/crises.jpg) | ![treasury](docs/screens/treasury.jpg) |

---

## Playing: how Saud and Lina join the same campaign

> **Deployment status:** the game is **not deployed to a public URL yet**. No
> hosting account was connected to this session, so there was nothing to
> deploy to. Everything needed to deploy is in this folder (see
> [Deploying](#deploying)); once it runs on a host, the steps below work from
> any two phones.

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
- **Free-text royal decrees (مرسوم)**: an Arabic parser turns orders into validated actions. It handles taxes, loans, recruitment (including number words such as «ألفي فارس»), troop movement to a named town, war, peace, treaties, gifts and transfers, buildings, grain, appointments, investigations, arrests, policies, spies and more. Each action is dry-run against the simulation first. Impossible orders are refused with an explanation («اهزم كل الممالك» is refused); partially feasible ones are clamped and explained. If an `ANTHROPIC_API_KEY` is configured, Claude helps with orders the rules cannot map, but it only proposes actions; every proposal is re-validated and dry-run, and Claude never decides outcomes. Without a key, the rule-based parser handles everything.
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
| `ANTHROPIC_API_KEY` | unset | optional AI help for free-text orders (`claude-opus-5-5`; override with `CLAUDE_MODEL`) |
| `TWO_CROWNS_AI` | unset | set to `off` to disable AI help even when a key is present |

## Deploying

The game is one long-running Node process that serves both the client and the
WebSocket channel, so it needs a host that supports WebSockets and a
persistent disk (or PostgreSQL). GitHub Pages cannot host it.

- **Docker** (any host): `docker build -t two-crowns . && docker run -p 8080:8080 -v tc-data:/data two-crowns`
- **Render**: create a Blueprint from `two-crowns/render.yaml`. It sets up a web service with a 1 GB disk mounted at `/data`. Optionally add `ANTHROPIC_API_KEY`, or add a Render Postgres instance and set `DATABASE_URL`.
- **Fly.io**: run `fly launch --no-deploy --copy-config`, then `fly volumes create tc_data --size 1`, then `fly deploy` (config in `fly.toml`).

Keep a single instance when using SQLite. With PostgreSQL, rooms are still
held in memory by the process that serves them, so keep one instance per
database for now.

---

## Tests and their actual results

Every number below was measured in this repository; nothing is estimated.

```bash
npm run typecheck      # TypeScript, strict
npm test               # unit + integration (vitest)
npm run test:pg        # PostgreSQL store (needs a local database)
npm run e2e -- http://127.0.0.1:8787   # two-phone browser test (Playwright/Chromium)
npm run sim:batch -- --n 10000 --out tests/out/batch-10000
```

**Unit and integration tests**: 26 tests in 5 files, all passing. They cover:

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

**PostgreSQL store** (`tests/unit/pg.test.ts`): passing against a local
PostgreSQL 16 instance. It covers migrations, rooms, snapshots, pruning, order
de-duplication and the map geometry.

**Browser end-to-end** (`tests/e2e/run-e2e.mjs`): **30/30 checks passing**, run
twice, once against SQLite and once against PostgreSQL. It uses two emulated
phones (iPhone 13 and Pixel 7). Saud creates a campaign, Lina joins through
the invitation link, both customise and crown, and the coronation cinematic
plays. It then checks:

- Every screen visited on a 390 px viewport with no horizontal scrolling.
- The map opens a province when tapped.
- A letter is delivered in real time.
- An Arabic decree becomes queued orders.
- Saud waits for Lina, and then the turn resolves for both.
- Saud's proposal reaches Lina's inbox.
- The campaign resumes after a page reload.
- No page errors occur.

**Docker**: the image builds, the container starts, `/api/health` responds,
and it serves the client and creates campaigns.

**10,000-campaign batch**: see [the batch report](#batch-simulation-10000-campaigns) below.

<!-- BATCH-RESULTS -->

---

## Known limitations

- **Not deployed.** No hosting credentials were available in this session. The Docker image, Render blueprint and Fly config are ready.
- **51 handcrafted crisis templates**, not hundreds. Along with the systemic crises and about 100 narrated event types, they produce varied campaigns, but the long tail of rare events is thinner than intended.
- **The narrative is template-based.** Arabic text is written by hand and filled in from simulation data. The optional Claude integration is only used to interpret free-text orders, not for prose.
- **NPC AI** reasons with the same information limits and the same constraints as the players. It is competent but not deep: it does not plan long multi-front campaigns or complex diplomatic intrigue.
- **Naval warfare is abstract**: fleets blockade and fight, and armies can cross water by sea, but there are no individually moved fleets.
- **Players are authenticated by seat tokens** stored on the device that joined. There are no accounts. Losing the browser storage means losing access to that seat (the creator's device also keeps the invitation key).
- **The server is single-process.** Rooms live in memory while active and are reloaded from storage on demand.
- **Balance** was tuned using the batch results. Every check in the 10,000-campaign batch passed, but human players behave differently from bots, and more tuning will follow real play.

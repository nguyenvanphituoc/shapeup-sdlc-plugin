# Working vocabulary

The [glossary](glossary.md) holds the harness's own terms. This page holds **outside** terms people use when they talk about
working with coding agents, and about building games — checked against sources, and set beside what the harness does
about each one. It is a reading aid, not a spec: nothing here changes how a run behaves.

How to read the tables:

- **Standing** says how settled the term is. *Established* — defined by a documentation page, a standards body, a
  textbook or a conference talk. *Community* — used widely, defined by no one. *Unverified* — no source found using it this way.
- **Sources** are marked *opened* (the page was read) or *snippet* (only the search result was read). Treat a snippet as a
  lead, not as proof.
- **In the harness** names what the harness does that matches the term, or says there is nothing. A blank match is an answer.
- Researched on 2026-12-29. Nothing here is a measurement; the sources are blogs, wikis and documentation, and some are weak.
  Where a term's usual definition differs from the gloss it was handed over with, the row says so.

## Finding the terms that apply to a step

Which of these terms matter depends on the step in hand, and the workflow already says what a step touches. Do not pick
terms from memory and do not key them to a product type: follow the step's contract.

1. **Read the step.** Find it in `kernel/shapeup/blueprint.json` (or take it from what `K run next` returned). It names what
   it `runs` (the loop, the kernel, a gate or an agent) and its `unit`. A loop activity or a gate declares what it `reads` and
   `writes`; an agent step declares an `order`: the paths it may write (`allowed`), the ones it may not (`frozen`) and the
   ones it owns (`own`), and the fields it is handed (`payload`).
2. **Collect the files the contract names.** The unit's own file (`skills/building/<unit>` for an activity, `skills/<unit>/SKILL.md`
   for a worker) and every path under `reads`, plus the `frozen` paths of an order that are files to read (the plan), with `<spec>` as
   `shapeup/<slug>/` and `<run>` as `.shapeup/<slug>/`. For the build and the evaluation these include the plan, and the pitch it
   came from — which is where a feature brings its own words.

   Run on the harness's own skill files today, the lookup finds nothing: they use none of these outside terms. Terms arrive with a
   feature's pitch and plan, so the lookup is worth running on those.
3. **Look the terms up in those files.** The command reads the bold term in the first cell of every row on this page, ignores
   case and hyphens, and prints the terms the files use:

   ```sh
   terms=$(grep -oE '^\| \*\*[^*]+\*\*' docs/vocabulary.md | sed -E 's/^\| \*\*//; s/\*\*$//' | tr 'A-Z-' 'a-z ' | sed -E 's/^the //' | sort -u)
   for f in <the files from step 2>; do echo "## $f"; tr 'A-Z-' 'a-z ' < "$f" | grep -owF -f <(echo "$terms") | sort -u; done
   ```

   Plurals and other inflected forms are not matched (`sightline` misses `sightlines`); grep the stem when a file is likely to use one.
4. **Read the row, not just the hit.** A hit is a lead. Open the term's row, take its **Standing** into the wording — never
   present a *Community* or *Unverified* term as settled — and, for the agent-work terms, read **In the harness** for what the
   harness already does about it.
5. **No hit is an answer.** Import no term a step's files do not use. A step whose files name none has none to apply.

The command depends on one layout: the first cell of each row stays the bold term. Keep that when you add a row.

## Working with agents

| Term | Standing | What it means | In the harness | Sources |
|---|---|---|---|---|
| **shift left** | Established | Do testing — and now security and deployment checks — early in the lifecycle instead of at the end. A defect found late costs more to fix. | The slice check runs after every build attempt, not once at the end of a round; a slow check is deferred to once per round on purpose. | [CNCF glossary](https://glossary.cncf.io/shift-left/) (opened) |
| **empirical** | Established word, no agent-specific definition | Rests on observation or experiment, not on argument. For an agent: it ran the code and showed the output, rather than reasoning that it should work. | "A claim names its file": *done*, *green* and *shipped* cite kernel output. A check must also be shown red once without the behaviour it names. | [Willison, agentic manual testing](https://simonwillison.net/guides/agentic-engineering-patterns/agentic-manual-testing) (snippet) |
| **restate in your own words** | Community; the technique is "Rephrase and Respond" in the literature | The model rewords the request, and fills in what was missing, before it answers. It checks understanding; it does not guarantee it, so a person or a plan still has to confirm the restatement. | The plan turns a pitch into requirements and cases before any build, and `/ship plan` stops there so a person can read it. No step asks a worker to restate its order. | [arXiv 2506.05614](https://arxiv.org/pdf/2506.05614) (snippet) |
| **implicit invariants** | Community — a descriptive phrase; "invisible invariants" is the nearer match in print | A condition that must always hold but lives only in people's heads or in convention — no type, test or assertion enforces it. Agents break rules they cannot see. | The opposite is the house style: the invariants are written down (see Architectural Invariants in [how a run works](how-a-run-works.md)) and the guarding hooks enforce the ones that can be. | [DEV: invisible invariants](https://dev.to/aiexplore369zoho/coding-assistants-dont-fail-on-hard-problems-they-fail-on-invisible-invariants-1e76) (opened; it does not use the exact phrase) |
| **implicit state machines** | Unverified as a fixed term | Behaviour that depends on states and transitions — flags, status fields, call order — that were never declared as a state machine. | The workflow is declared as data, one blueprint file, and a run's next step is read off the files on disk — never from stored status. | none found |
| **lint rule** | Established | One check a linter applies to source code: style problems, likely bugs, dead code. The cheap way to turn a repeated review comment into a block. | `/retro --fix` turns a rule that did not hold into a check of the project; the rule is then marked *enforced* and stops being loaded. The knowledge base also has its own lint. | [Wikipedia: Lint](https://en.wikipedia.org/wiki/Lint_(software)) (opened) |
| **deterministic checks** | Established idea; the phrase is community in agent writing | Checks whose result depends only on their input — tests, linters, type checkers, schema validators — with no model judgement in them. A flaky test or an LLM grader is not one. | The kernel is the deterministic half of the harness; a slice check is an exit code and a hash, and the evaluator re-computes the hash. Judgement is left to the evaluator and the gate agent. | [Thoughtworks: engineering the harness](https://thoughtworks.com/insights/blog/architecture/engineering-the-harness-a-practical-pattern-for-reliable-coding-agents) (snippet) |
| **formal verification** | Established | Proving or refuting that a system meets a formal specification, by model checking or theorem proving. It guarantees what the spec states and nothing more. | Not used. The harness proves itself with fixtures and structural checks, and says that nothing proves a model's behaviour. | [Wikipedia: Formal verification](https://en.wikipedia.org/wiki/Formal_verification) (opened) |
| **property-based testing** | Established | State a property ("sorting keeps the elements and orders them"); the library generates many inputs, checks it, and **shrinks** a failure to a minimal case. Popularised by QuickCheck. The gloss "random data" leaves out the spec-driven generation and the shrinking. | Not used by the harness. The nearest hand-run practice is the edge hunter's "boundary overflow" lens. | [Hypothesis docs](https://hypothesis.readthedocs.io/) (snippet) |
| **fuzzing** | Established | Feeding a program malformed or unexpected input to find crashes and vulnerabilities. Modern fuzzers are mostly coverage-guided, not purely random. | Not used by the harness. A crash is evidence that does not depend on the agent's own report, which is why it fits an agent's output. | [OWASP: Fuzzing](https://owasp.org/www-community/Fuzzing) (snippet) |
| **gardening** | Community; the agent sense comes from one primary page | In OpenAI's harness-engineering post, a recurring "doc-gardening" agent scans for stale docs and opens fix-up changes, under the heading "Entropy and garbage collection". So: automated, recurring clean-up against drift — not only manual tidying. | `/retro` keeps the rules current; the repo's own maintenance audit is the same job done by hand for this plugin's docs. | [OpenAI: harness engineering](https://openai.com/index/harness-engineering/) (opened) |
| **swarm** ("swarm it") | Community — the noun is semi-established, the verb phrase is not | A coordinator splits one task among many parallel agents, often with a verifier. Thoughtworks lists it as a technique with high cost and low maturity, best with detailed specs and strong tests. | Only the narrow form: slices that share no file may be built at the same time; one writer applies every ledger change. | [Thoughtworks Radar: coding agent swarms](https://www.thoughtworks.com/en-au/radar/techniques/coding-agent-swarms) (opened) |
| **maximum entropy** | The statistics meaning is established; the prompting meaning is unverified | Jaynes: among the distributions that fit your constraints, take the one with the highest entropy. A higher sampling temperature flattens the next-token distribution, which loosely resembles "more diversity" — but unconstrained, it gives incoherent output. | Nothing. A run wants reproducible steps, not diverse ones. | [Temperature and entropy in LLMs](https://alexdruso.github.io/temperature-and-entropy-llms/) (snippet) |
| **effort max** | Established as a setting, not as a phrase | `max` is a documented effort level next to `low`, `medium`, `high` and `xhigh`: no limit on spending beyond the output cap. The docs reserve it for finding a model's ceiling, because it is slower and dearer and can overthink. It is not a sentence to put in a prompt. | Nothing in a run sets it; the model and its effort are the launching session's choice. | [Claude API: effort](https://platform.claude.com/docs/en/build-with-claude/effort) (opened), [Claude Code: model config](https://code.claude.com/docs/en/model-config) (opened) |
| **megacook** | Community, weak | Slang for "let it cook": leave an agent to work on its own, at length. Found only as the name of a small third-party skill. It does nothing unless something defines it. | Nothing. A run says what it wants in a plan and checks, not in a mood. | [skills directory entry](https://www.skillsdirectory.com/skills/misakago-mega-cook) (snippet) |
| **make no mistakes** | Community — a known joke | Tacked onto a huge one-line request. No controlled study found that it helps, and some reports say it backfires. Say what to check instead: success criteria, tests, a verification step. | The harness's answer is the check: a result is believed because of the file it cites, not because the worker was told to be careful. | [claudefolio](https://claudefolio.com/blog/why-people-tell-ai-to-make-no-mistakes) (opened) |

## Building games

None of this has a counterpart in the harness, so the tables have no "In the harness" column. These terms reach a step the
same way every other term does: through the files its contract names (see the next section), not through a rule about what
kind of product is being built.

### Feel and control

| Term | Standing | What it means | Sources |
|---|---|---|---|
| **favor the shooter** | Established idiom | Server-side lag compensation rewinds time so a shot is judged on what the shooter saw when firing. The price: a target can be hit after it has taken cover on its own screen. The rewind is capped — roughly 250 ms to 1 s. | [Photon Bolt: lag compensation](https://doc.photonengine.com/bolt/v1/community-wiki/bolt-essentials/lag_compensation) (opened) |
| **bullet magnetism** | Established as aim-assist jargon | Aim assist that nudges a shot toward a target the reticle is *near*. Often done as a hit-check tweak rather than a bent bullet, so a developer may call "magnetism" a misnomer. | [Halopedia: Auto-Aim](https://www.halopedia.org/Auto-Aim) (opened) |
| **hit confirmation** | Community — the concept is established, the phrase is not | Feedback that a hit landed: hit marker, hit sound, the target reacting. The usual names are "hit marker" and "hit feedback". | [GDC 2024 notes, Naughty Dog](https://media.gdcvault.com/gdc2024/Slides/GDC+slide+presentations/Mattson_Derek_ASecondShot_Notes.pdf) (snippet) |
| **sound occlusion** | Established | Audio is filtered or attenuated when geometry blocks the path from source to listener. Engines split it: *obstruction* (direct path blocked, reverb intact) and *occlusion* (source fully hidden). | [CryEngine docs](https://www.cryengine.com/docs/static/engines/cryengine-5/categories/23756816/pages/44964914) (snippet) |
| **audio prioritization** | Established; usually called voice limiting | When too many sounds play, the engine caps concurrent voices and drops or virtualises by priority — quietest, oldest, farthest, or flagged unimportant. | [Unreal: sound concurrency](https://dev.epicgames.com/documentation/unreal-engine/sound-concurrency-reference-guide) (snippet) |
| **silhouette readability** | Established | A character's solid-black outline should still say who it is, at a distance, in poor light or in motion. "What they are doing" is a common extension, not the strict test. | [Valve, GDC 2008](https://cdn.steamstatic.com/apps/valve/2008/GDC2008_StylizationWithAPurpose_TF2.pdf) (snippet) |
| **air strafing** | Established, community origin | Steering in mid-air by combining strafe keys with mouse turning. In Quake-family games the air-acceleration rules can also gain or keep speed; Quake itself does not give a speed gain, so it varies by game. | [Wikipedia: Strafing](https://en.wikipedia.org/wiki/Strafing_(video_games)) (opened; does not use the exact phrase) |
| **momentum preservation** | Community, weak sources | Informal name for keeping velocity across state changes — jump, slide, landing, turn — instead of zeroing it. Broader than "switching actions". | [Apex Legends making-of](https://videogames.si.com/features/apex-legends-making) (snippet) |
| **input buffering** | Established | The game stores a press made shortly before the character can act and runs it at the first chance inside a short window. Fighting games, Smash, platformer jump buffering. | [SSBWiki: Buffer](https://www.ssbwiki.com/Buffer) (snippet) |
| **weight transfer** | Established, in two senses | Animation: load shifts from one foot or side to the other, shown in hips, pose and timing. Vehicle dynamics: the shift of mass relative to the wheels under braking, acceleration and cornering. The gloss mixes them. | [Wikipedia: Load transfer](https://en.wikipedia.org/wiki/Load_transfer) (opened; vehicle sense) |
| **drift forgiveness** | Unverified | No use of the exact phrase found. It reads as a description of drift assist: a wider steering range or auto-countersteer so slides are recoverable. Do not cite it as jargon. | [EA: NFS Heat handling model](https://ea.com/games/need-for-speed/need-for-speed-heat/news/under-the-hood-the-handling-model) (snippet) |
| **active ragdoll** | Established | A ragdoll whose joints are driven by motors, controllers or target poses, so the character reacts physically yet still tries to balance or follow an animation. The opposite is a passive ragdoll that goes limp. | [Game Developer: animating active ragdolls](https://gamedeveloper.com/design/8-tips-for-animating-active-ragdolls) (opened) |

### Level and pacing

| Term | Standing | What it means | Sources |
|---|---|---|---|
| **the 40-second rule** | Community; origin disputed | Open-world heuristic: something interesting about every 40 seconds. One article credits the Witcher 3 team, with no primary source. Variants run 30–40 seconds. Do not merge it with "30 seconds of fun", which is about a repeatable core loop. | [DTF article](https://dtf.ru/games/70450) (opened; Russian) |
| **visual weenie** | Established as "weenie" (Disney) | A tall, distinctive landmark that *draws* people toward a destination; orientation is a side effect. Disneyland's castle is the standard case. | [Scott Rogers, GDC 2009](https://craphound.com/disneylandleveldesign.txt) (opened; uses "landmarks that draw guests", not the exact phrase) |
| **sightlines** | Established | What a player can see from a position — how far, which way, how much. Designers open and block views deliberately to shape combat and navigation. | [Game Developer: line of sight](https://gamedeveloper.com/design/better-level-design-via-line-of-sight) (opened) |
| **AI director** | Established | A system that controls pacing and the placement of enemies and items from the player's state. Left 4 Dead's Director; a simpler form appeared in Half-Life 2: Episode Two. | [Wikipedia: Left 4 Dead](https://en.wikipedia.org/wiki/Left_4_Dead) (opened) |
| **invisible tutorial** | Established, informal | Teaching a mechanic through level design and safe demonstration, with no text prompt. World 1-1 is the textbook case; "without noticing" is the aim, the sources say "gradually and naturally". | [Wikipedia: World 1-1](https://en.wikipedia.org/wiki/World_1-1) (opened) |

### Systems, interface and economy

| Term | Standing | What it means | Sources |
|---|---|---|---|
| **systemic interactions** | Established as "systemic design"; the exact phrase is descriptive | Consistent rules apply to every object, NPCs included, and their interplay yields outcomes nobody scripted. Immersive-sim lineage: Looking Glass, Arkane. | [Wikipedia: Immersive sim](https://en.wikipedia.org/wiki/Immersive_sim) (snippet) |
| **diegetic UI** | Established | Interface that exists in the game's fiction and could be perceived by the character. The opposite — HUD bars, menus — is non-diegetic. Dead Space's suit-spine health bar. | [Wikipedia: Diegesis](https://en.wikipedia.org/wiki/Diegesis) (opened) |
| **audio ducking** | Established | One signal's level drops while another is present, usually by sidechain compression. In games it lowers music and ambience under dialogue or a critical cue — often everything but dialogue, not only music. | [Wikipedia: Ducking](https://en.wikipedia.org/wiki/Ducking) (opened) |
| **loot gradient** | Unverified | No source defines it. Real neighbours: the loot or power curve (rewards escalate with enemy difficulty), rarity tiers, and the goal-gradient effect, which is different — effort speeds up as the goal nears. | [Laws of UX: goal-gradient](https://lawsofux.com/goal-gradient-effect/) (snippet) |
| **variable-ratio reward** | Established | A reward arrives after an unpredictable number of responses, averaging *n*. It yields high, steady response and strong resistance to extinction. Origin: Ferster and Skinner, 1957. Whether *players* prefer it is less clear than the animal research suggests. | [Wikipedia: Schedule of reinforcement](https://en.wikipedia.org/wiki/Schedule_of_reinforcement) (opened) |
| **pity timer** | Community, a de facto industry standard | Bad-luck protection: after *N* failed attempts a rare drop is guaranteed (*hard* pity) or likelier (*soft* pity). It counts attempts, not time. | [Plarium glossary](https://plarium.com/en/glossary/pity-system/) (snippet) |
| **economy sink** | Established; "sinks and faucets" | A sink removes currency or resources from the economy — repairs, fees, taxes, consumables; faucets add them. Balancing the two controls inflation. | [Android Developers: sources and sinks](https://android-developers.googleblog.com/2015/10/virtual-currency-sources-and-sinks.html) (opened) |
| **encumbrance** | Established | A carry limit by weight or slots. Going over slows the character, roots it, drains stamina or blocks pickup — slowdown is one penalty among several. | [Game Developer: encumbrance](https://gamedeveloper.com/design/encumbrance-in-video-games) (opened) |
| **rubber banding** | Established, two unrelated meanings | (a) Catch-up design: the **AI opponents** slow when you lead and speed up when you trail — the game adjusts them; it does not pull the player who is behind. (b) Netcode: a character snaps back because the server rejected the client's predicted position. | [Game Developer: rubber banding as a design requirement](https://gamedeveloper.com/design/rubber-banding-as-a-design-requirement) (opened) |
| **one-shot protection** | Community; a named mechanic in Risk of Rain 2 only | A rule that stops one hit from killing a character at or near full health, usually by capping the hit below lethal. Not the same as mercy invincibility (brief immunity *after* a hit). | [Risk of Rain 2 wiki: Health](https://riskofrain2.wiki.gg/wiki/Health) (opened) |

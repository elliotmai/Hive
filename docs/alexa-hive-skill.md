# Alexa, open Hive

A custom Alexa skill that answers from Ask Hive's `alexa` app
(`netlify/lib/alexa.mjs`, `netlify/functions/alexa.mjs`, `POST /api/alexa`).
Built 2027-01-01 on dev. Files for Amazon: `alexa/skill.json` and
`alexa/interactionModels/custom/en-US.json`.

## What it does
- "Alexa, launch ranch hive" starts a conversation. "Alexa, ask ranch hive what is for dinner" is one question.
- Answers are one to three spoken sentences: tasks, shopping list, meal plan, pantry, farm chores, trips.
- Writes (`task_add`, `kitchen_add_shopping`) are only drafted. Hive says what it drafted and asks "Say yes to save it, or no." A yes in the same conversation saves; a no drops it. Nothing saves without a spoken yes.
- Left out on purpose (anyone in the room can talk to an Echo): notes, money, jobs, Folks, drinks, Hive Brain search, remembered facts, calendar, deletes, messages.

## Safety
- `alexaVerify.mjs` checks Amazon's certificate URL, certificate chain, RSA-SHA256 signature, 150-second timestamp and that the application id is ours (`ALEXA_SKILL_ID`). With none set, everything is refused.
- It acts as ONE dedicated speaker account named by `ALEXA_POD_USER` (its Hive account id, so there is no key to store or leak), never as a person. Optional `ALEXA_ALLOWED_USERS` limits it to listed Alexa user ids.
- 20 asks per 10 minutes, plus Ask Hive's 150 a day.
- Alexa allows about 8 seconds. It uses `claude-haiku-5-5` (override with `ALEXA_MODEL`), at most 5 tool rounds, and cuts off at 6.3 seconds with "That is taking too long. Try a shorter question."

## Setup (Eli's Amazon sign-in needed)
1. developer.amazon.com/alexa/console/ask, Create Skill, name Hive, English (US), Custom, Provision your own.
2. Build tab, JSON Editor: paste `alexa/interactionModels/custom/en-US.json`, Save, Build. Alexa would not route "hive" or "home hive" (simulator said not supported), so the invocation name is "ranch hive".
3. Endpoint: HTTPS, `https://dev--fridge-board-7u23.netlify.app/api/alexa`, certificate type "My development endpoint has a certificate from a trusted certificate authority" (wildcard option for netlify.app). Copy the skill id (amzn1.ask.skill…).
4. On the Hive site (dev context) set `ALEXA_SKILL_ID` and `ALEXA_POD_USER`.
5. Test tab: enable testing in Development, type "launch ranch hive" (the simulator rejects "open ..."; "ask ranch hive what is for dinner" also works). The skill is then on every Echo signed in to that Amazon account.

## Not built or not tested
- Not run against real Alexa (needs Eli's Amazon sign-in); the tests use made-up certificates and requests.
- The Echo acts as the household: on dev `ALEXA_POD_USER` is the Kitchen screen account (a household screen account in Mai-Mertz), the same identity the wall screens use. No new account was made. Later, voice IDs (Alexa personId) can map to people, linked only by a code read out by the Echo and entered while signed in to Hive.
- No production endpoint yet (waits for the next dev to main release).
- Calendar is left out because the speaker account has no Google link.


## Voices and what they can do

- **Unrecognized voice** (the default): acts as the household account with the household tools only (tasks, shopping, meals, pantry, chores, trips).
- **Linked voice**: say "Alexa, launch ranch hive", then "link my voice". The Echo reads out a 6-digit code (single use, 10 minutes). Type it into Hive, Settings, Alexa voice, while signed in. Five wrong tries lock linking for ten minutes. After that the voice acts as that person, with the same Hive Brain tools Claude has in chat (tasks, notes, calendar, kitchen, farm, trips, Folks, LearnLeaf, Flight Watch, Auction Watch, saved facts). Only the tool groups a question needs are sent to Claude (`GROUPS` in `netlify/lib/alexa.mjs`) so answers fit Alexa's eight seconds.
- Never by voice: deleting, messaging anyone, money, jobs, Journal and other personal apps, saving or forgetting memory. Adds and changes are drafted and saved only after a spoken "yes".
- Needs a voice profile in the Alexa app with "Personalize skills" on. "Forget my voice" (spoken) or Unlink in Settings removes it.
- Tables and functions: `supabase/migrations/20270101230000_alexa_voices.sql` (brain.alexa_voices, alexa_codes, alexa_attempts). Apply it to the project before deploying the code that uses it.

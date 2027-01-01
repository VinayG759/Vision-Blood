# Vision Blood

**Every hospital and every blood bank has an agent, and those agents talk to each other to find blood fast.**

When a hospital runs out of a blood group, someone starts phoning around. With Vision Blood, one press makes the hospital's agent ask the agents of every other hospital, blood bank and the blood register at once. The nearest place that has the blood gets a red alarm on its screen, calls the hospital by voice, and sends it.

<p>
  <img src="pictures/hospital.jpg" alt="The hospital's screen: Eastside is the nearest, 3 units of AB negative, 4 km away" height="330">
  <img src="pictures/blood-bank-phone.jpg" alt="The blood bank's phone: AB negative needed now, with a button to call the hospital" height="330">
</p>

## Try it

Open **https://vision-blood-lakeside.vercel.app** on a computer. No account and no key are needed.

1. The first page explains the project. Press **Try an emergency** to open the hospital's screen.
2. Press **Show the blood bank beside**. Eastside's own site opens next to the hospital, and you play both sides.
3. Back on Lakeside, press **Find blood now**.
4. Eastside's screen turns red. Press **Call**, and answer on Lakeside.

With both sides on one computer the call plays no sound. To talk for real, press **Connect a phone** instead, open Eastside on your phone and press **Start shift** there.

Press **Agents** at the top to watch the agents work: who is asked, who is reading its database, and what each one replies. **Watch again slowly** replays a finished search. It shows only what really happened.

Press **Log** for every request and its answer: agent to agent, to the AI, to each database and to our server. Each row opens to the exact data sent and received, with the time and the tokens, and the whole log can be downloaded. Keys, room codes and voice call set-up are left out.

Switch on **Test: one bank lies** before you search. Eastside's agent is then given a false number, and our code refuses its claim because Eastside's own record says otherwise.

Press **See the receipt** at the end for every step, its time, and who did it: an agent, plain code or a person.

Press a building in the city, or the name at the top left, to go to another site.

| Site | Address |
|---|---|
| Lakeside Hospital | https://vision-blood-lakeside.vercel.app |
| Northgate Hospital | https://vision-blood-northgate.vercel.app |
| Eastside Blood Bank | https://vision-blood-eastside.vercel.app |
| Riverside Blood Bank | https://vision-blood-riverside.vercel.app |
| National Blood Register | https://vision-blood-register.vercel.app |

Every place, name, phone number and stock count is made up. This is a demonstration, not a medical service.

## How it works

1. **One press, two agents.** The hospital's `blood_finder` asks four other websites the same question. At the same time its `storage_agent` checks the hospital's own database. If the blood is already there, nobody else is alarmed.
2. **Each site answers for itself.** Every site has its own agent, its own web address and its own PostgreSQL database.
3. **Plain code picks the place, not AI:** the nearest one whose stock is enough and less than a day old. Expired bags are never counted, and the bank's screen says which bag to give first: the one closest to expiry. Before a place is told, its agent's claim is compared with its own record, and a claim of more than the record shows is refused. This works only where there is a record to compare with. AI never ranks patients or decides which blood is safe.
4. **People agree by voice.** The nearest place's screen rings, its agent writes one line for the staff, and they call. The hospital answers in the browser. If nobody calls in 45 seconds and another place has the blood, that one is told next.
5. **The register is told.** After a delivery the blood bank's agent reports its new count to the register, and shows the receipt. The number is read from the bank's own database, so neither the AI nor a typed message can change it. The register's page shows each count and when it was reported.

**Connect your own site** asks any website that follows the [open agentic web](https://github.com/cognizant-ai-labs/agentic-web) specification. It checks the site's files, has another team's agent, [Agent Customs](https://montbaga.github.io/agent-customs/), inspect the site, sends the one question you see, and shows the reply word for word. An outside site is marked "not verified" and is never used in an emergency.

## The parts

| Folder | What it is |
|---|---|
| `web/` | The five websites, built from one React page. `web/agents/` holds what each agent is told. |
| `web/toolkit/` | The organisers' runtime and build scripts, unchanged. |
| `switchboard/` | A FastAPI server: the private room each visitor's screens share, the databases, and the AI requests. |

| Site | Agents |
|---|---|
| Lakeside Hospital, Northgate Hospital | `blood_finder`, `storage_agent`, `outside_reader`, `site_checker` |
| Eastside Blood Bank, Riverside Blood Bank, National Blood Register | a stock desk and `alert_agent` |

## What is sent where

- The hospital's page shows the four sites and the exact question before anything is sent.
- Messages go to the AI service through our server, so its key never reaches a browser. With your own key they go straight from your browser to the service you chose, and the key stays in that browser. You can delete it on the same page.
- No patient name or detail is asked for.
- A voice call goes directly between the two browsers, or through a relay when their networks need one. Our server only connects them.

## Run it on your computer

You need Node.js 24, [uv](https://docs.astral.sh/uv/), Google Chrome and PostgreSQL installed. The project starts its own database server on port 5433 and leaves any other one alone.

```
cd web
npm install
npm run dev:all -- --fake
```

Open http://localhost:8101, press **Try an emergency**, then **Show the blood bank beside**. `--fake` replaces the AI with a script, so it is free. For real agents, copy `switchboard/.env.example` to `switchboard/.env`, fill in the key, and leave out `--fake`.

## Tests

```
cd web && npm test
cd switchboard && uv run pytest
```

## Licence

[MIT](LICENSE), except for these parts, which keep their own licences:

- `web/toolkit/`: the runtime and build scripts from the [open agentic web](https://github.com/cognizant-ai-labs/agentic-web) repository, Apache 2.0 ([text](web/toolkit/LICENSE)).
- City models: KayKit City Builder Bits by Kay Lousberg, CC0.
- Icons: Lucide, ISC. Font: Barlow, SIL Open Font License.

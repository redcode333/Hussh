<p align="center"><img src="design/assets/owl-calm.svg" width="96" alt="Shh the owl"></p>
<h1 align="center">Hussh</h1>
<p align="center">AI gets the work, not the secrets.</p>

Hussh is a small desktop island that stops keys, customer data and confidential text from reaching AI tools, without stopping the work.
It cleans pastes and files on the laptop and holds a coding agent's reads of secrets.
The security team sees what nearly left, as masked data only, in a dashboard called Watchtower.

## The 60-second demo
| | Do this | What happens |
|---|---|---|
| 1 | Copy an API key, switch to an AI tool, paste | The tool gets `[KEY_1]` |
| 2 | Paste a paragraph about buying a company | The LLM judge says "Looks like an acquisition" (needs a model key, below) |
| 3 | Drop a customer CSV on the island | A cleaned copy, risk 100 → 0 |
| 4 | Ask Claude Code to read `.env` | Held; Claude is told to ask you |
| 5 | Open Watchtower | All of it, with no real values |

The script for filming it, with every click: [`fixtures/demo-script.md`](fixtures/demo-script.md).

![A key held back from ChatGPT](docs/screens/clipboard-guard.png)
![A file cleaned in the drop zone](docs/screens/drop-zone.png)
![A coding agent's read of .env held](docs/screens/agent-guard.png)
![Watchtower](docs/screens/watchtower.png)

All data in the screenshots is invented.

## Architecture
```mermaid
flowchart LR
  subgraph laptop["Employee laptop: Hussh island"]
    sensors["Clipboard guard<br/>Drop zone<br/>Agent Guard hook"]
    engine["Engine: detect, mask, score<br/>works offline, no AI"]
    vault["Originals, encrypted,<br/>30 minutes"]
    sensors --> engine
    engine --- vault
  end
  subgraph server["Your server"]
    api["Events in a hash chain<br/>Whispers, policy, AI tool registry, company words"]
    tower["Watchtower"]
    api --- tower
  end
  llm["LLM provider or Ollama<br/>(optional)"]
  engine -- "masked text, hashes, counts" --> api
  api -- "policy, hashed word list" --> engine
  api -. "masked text" .-> llm
```

## Quick start (demo mode)
Windows, Node 22.18 or later. Throwaway database, invented data.

```
npm install
npm run build
npm run demo -w @hussh/watchtower     # keeps running: http://127.0.0.1:8080, password demo-admin-passphrase
npm start -w @hussh/island            # in a second terminal
```
In the island: tray icon, Settings, server `http://127.0.0.1:8080`, enrolment code `demo-enrolment-code`.
Then open `fixtures/ai-page.html`, a local page Hussh treats as an AI tool. It sends nothing.

### The installer
`Hussh-Setup-0.1.0.exe` installs for your user only, with no admin rights. Build it with `npm run dist -w @hussh/island`, or download the `Hussh-Setup` artifact from the latest CI run on `main` (GitHub sign-in needed).

The installer is not signed, so Windows SmartScreen warns about it: choose **More info → Run anyway**.

- Settings has "Start Hussh when I sign in" (off by default) and "Install Agent Guard for Claude Code" ([how it works](docs/agent-guard.md), needs Node.js).
- Uninstalling removes the Agent Guard hook.

## Real deployment
```
cp server/.env.example server/.env    # fill in: see below
docker compose --env-file server/.env up -d --build
```

| Variable | Meaning |
|---|---|
| `SERVER_MASTER_KEY` | 32+ random characters. Seals the keys and company words in the database |
| `ADMIN_PASSWORD_HASH` | From `npm run hash-password -w server` |
| `ENROLMENT_CODE` | 12+ characters; laptops register with it |
| `POSTGRES_PASSWORD` | Letters and digits |
| `TRUST_PROXY` | `true` behind a reverse proxy |

HTTPS, backups, key rotation and enrolling laptops: [`docs/deploy.md`](docs/deploy.md).

**The LLM judge** is off until an admin turns it on: Watchtower, Settings, LLM judge; choose Gemini, an OpenAI-compatible service, Anthropic or Ollama, paste the key, switch Enabled on, "Save judge", "Test connection". The key is stored sealed and never shown again.

## Privacy model
**Never leaves the laptop:** the values Hussh found, your files, originals of what you copied, file names of dropped files, what a coding agent reads or writes.

**Sent to your server, only from a registered laptop:**
- pastes: masked text, the kinds of finding, salted hashes of some values, a score, which AI tool
- files: type, size range, counts, scores
- agent calls: for a held one, the tool and counts; for allowed ones, a count per tool
- the reason you type when you send an original
- at registration: the computer's name, a hash of your user name, team

**Sent to an LLM, only if an admin turns the judge on:** masked text of long pastes.

The dashboard shows people as pseudonyms; who it was takes a written reason, which is logged.

## Honest limits
- A tool to prevent mistakes, not to stop someone determined. Encoded text, screenshots and paraphrase get through.
- Names of people and postal addresses are only caught if listed as company words.
- Built and tested on Windows. macOS and Linux are untested, and there is no macOS build.
- AI tools are recognised by window title and address; only Chrome and Edge give their address. AI inside editors is not seen.
- Agent Guard covers Claude Code only, and has not been tried against every way an agent can read a file.
- The judge is a model's opinion. It can miss leaks and flag harmless text, and it answers after the paste.
- Anyone with an enrolled laptop could test guesses against the hashed word list.
- One server instance, one admin password.

The full list is in [`hack.md`](hack.md).

## Development
`npm test`, `npm run typecheck`, `npm run lint`. What changed in each step: [`CHANGELOG.md`](CHANGELOG.md).

Built for Hack The Core Weekly Hacks #05.

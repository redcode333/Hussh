# @hussh/engine

Finds sensitive data in text, masks it and scores the risk. Pure TypeScript: no network and no Node-only APIs, so it runs in the Electron renderer, the main process and the server. `tsconfig.json` sets `types: []`, so a Node API in `src/` fails typecheck.

The package exports TypeScript source. Use it through a bundler (Vite, electron-vite) or Node 22.18+ type stripping.

## Example

```ts
import { detect, mask, rehydrate, score, createMaskSession } from '@hussh/engine';

const session = createMaskSession();          // one per conversation
const findings = detect(pasted);
const { text, vault } = mask(pasted, findings, session);
// pasted: "mail demo.user@example.test"  ->  text: "mail [EMAIL_1]"
rehydrate('Sent to [EMAIL_1].', vault);       // "Sent to demo.user@example.test."

score(findings, { accountType: 'company', trainsOnInputs: false, retention: '30 days', exposure: 0.4 });
// { score: 20, band: 'allow', reasons: ['Contains 1 × email address', 'Company tool ...'] }
```

Company word list and Whispers:

```ts
import { buildCompanyList, detect, fingerprint } from '@hussh/engine';

const salt = 'per-organisation-random-string';
const companyList = buildCompanyList(['Project Nimbus'], salt);  // ship this, not the words
const found = detect('the project-nimbus launch', { companyList });
fingerprint(found[0]!, salt);                        // null: a codename is never fingerprinted
```

A term can carry a category (`customer`, `project`, `codename`, `person`); it is then masked as `[CUSTOMER_1]` and so on, otherwise as `[NAME_1]`:

```ts
buildCompanyList([{ term: 'Northwind Labs', category: 'customer' }], salt);
```
Terms of 1 to 3 words match whatever their case. So does the compact form, with spaces, dots, dashes and underscores removed or added: `NorthwindLabsInc`, `northwind-labs` and `Project.Falcon` all match. A full stop followed by a space ends a phrase.

## API

| Function | Returns |
|---|---|
| `normalize(text)` | `{ text, toOriginal(start, end), views }` |
| `detect(text, { companyList? })` | `Finding[]` sorted by position |
| `createMaskSession()` | state that keeps placeholders consistent |
| `mask(text, findings, session?)` | `{ text, vault }` |
| `rehydrate(text, vault)` | text with real values restored |
| `score(findings, destination?, { whispers?, bands? })` | `{ score, band, reasons }` |
| `fingerprint(finding, orgSalt)` | salted SHA-256 hex, or `null` unless the finding is a secret, hostname or structure name |
| `buildCompanyList(terms, salt)` | `{ salt, hashes, categories?, bloom }`: a Bloom filter prefilter plus salted SHA-256 to confirm |
| `hashTerm(term, salt)` | one term's salted SHA-256 |
| `warmUp({ companyList? })` | nothing; call once at start-up |

### Finding

`{ type, severity, start, end, value, canonical, source }`

- `value` is exactly `text.slice(start, end)`.
- `canonical` is the value with evasion tricks undone (decoded, separators removed).
- `source` is `plain`, `url`, `base64` or `hex`.
- `value`, `canonical` and the vault are raw data. They must not leave the device.
- `code-block`, `env-block`, `table-name`, `api-path`, `graphql-type` and `auth-logic` findings are context. `mask` leaves them readable.
- For `api-path`, `canonical` is lower case with ids replaced by `:id`.

### Severity

- **critical:** private keys, API keys and tokens, connection strings with a password, `password=` style assignments.
- **high:** card, Aadhaar, PAN, random-looking tokens, 5 or more distinct emails or phones.
- **medium:** one email or phone, IFSC, IP, internal host, company term, Stripe test key, placeholder password.
- **low:** code and `.env` blocks, SQL table names, REST paths, GraphQL type names, auth files and token-checking code.

### Score

`base` = worst item (95/75/50/20), plus 5 for each other item worth 75 or more, max 100. Multiply by the destination's `exposure` field: 0.4 company tool without training, 0.7 consumer account with opt-out, 1.0 personal or unknown (also used when there is no destination). Then take the higher of that and `whispers`. A critical credential never scores below 80. Bands: 0–25 allow, 26–50 warn, 51–79 clean, 80+ hold. Pass only the findings that would be visible; an empty list scores 0.

The same value gets the same placeholder only if it is written the same way. `4111 1111…` and `41111111…` get two, so that `rehydrate` restores the exact text.

Limits are listed in `../../hack.md`.

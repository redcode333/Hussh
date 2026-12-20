/**
 * Joins the state machine to the clipboard, the window in front and the engine.
 * Electron is not used here: main passes in what touches the operating system.
 */
import { createHash, randomUUID } from 'node:crypto';
import { detect, fingerprint, mask, score, type Band, type Destination, type Finding, type Vault } from '@hussh/engine';
import { maskable, visible } from '../../../shared/findings.ts';
import { JUDGE_FROM_CHARS, JUDGED_RISK, looksLike, SURE, type JudgeLabel } from '../../../shared/judge.ts';
import type { AccountType, GuardView } from '../../../shared/types.ts';
import type { LocalStore } from '../store.ts';
import type { Rules } from '../sync.ts';
import { cleaned, fillBack, restoreSession, severityOf } from './card.ts';
import { classify, type ForegroundWindow } from './destinations.ts';
import { initialGuard, step, type Dest, type Effect, type Input } from './machine.ts';
import { KEEP_MS, type Clipping, type ClipVault } from './vault.ts';

export type { JudgeLabel };

export interface GuardEvent {
  kind: 'paste' | 'exception';
  destination: { app: string; domain: string; accountType: AccountType };
  findings: { type: string; severity: string; fingerprint?: string }[];
  score: number;
  band: Band;
  action: 'allowed' | 'cleaned';
  maskedPreview: string;
  reason?: string;
  judge?: JudgeLabel[];
  ts: string;
}

export interface GuardDeps {
  clipboard: { read(): Promise<Clipping>; write(content: Clipping): Promise<void> };
  /** 'self' for Hussh's own windows and whenever it cannot tell: nothing changes then. */
  foreground(): Promise<ForegroundWindow | 'self'>;
  store: LocalStore;
  vault: ClipVault;
  rules(): Rules;
  report(event: GuardEvent): void;
  /** Asks the server about masked text. It may be slow or fail: nothing waits for it. */
  judge?(maskedText: string): Promise<JudgeLabel[]>;
  detectsPaste: boolean;
  now(): number;
  /** Something in view() changed. */
  changed(): void;
}

interface Card {
  id: string;
  findings: Finding[];
  hidden: Set<number>;
  masked: string;
  placeholders: string[];
  /** Every item masked: the only form of the text that may leave the laptop. */
  preview: string;
  filled: number;
}

/** A copy that the judge may be asked about, once it is pasted into an AI tool. */
interface Suspect {
  masked: string;
  answer?: Promise<JudgeLabel | null>;
  /** Set once the judge has answered. */
  label?: JudgeLabel | null;
  /** Where it was pasted when the judge was asked. */
  tool?: string;
  /** Tools where a paste with nothing else to report has been dealt with. */
  seen: Set<string>;
}

const PURGE_MS = 60_000;
const BANDS: Band[] = ['allow', 'warn', 'clean', 'hold'];

// Windows may hand text back with other line endings than it was given.
const hashOf = (text: string): string => createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');
const allOf = (findings: readonly Finding[]): Set<number> => new Set(maskable(findings).map((_, i) => i));

export function createGuard(deps: GuardDeps) {
  const { clipboard, store, vault, now } = deps;
  let state = initialGuard(deps.detectsPaste);
  let session = restoreSession(vault.placeholders(now()));
  let card: Card | null = null;
  let suspect: Suspect | null = null;
  /** Records that are waiting for the judge, to be sent as they are if the app quits. */
  const waiting = new Set<() => void>();
  let flash: GuardView['flash'] = null;
  let surface: GuardView['surface'] = null;
  let devAccount: 'company' | 'personal' | null = null;
  let seq = 0;
  let queue: Promise<unknown> = Promise.resolve();
  let published = '';
  let purged = now();

  const find = (text: string): Finding[] => detect(text, { companyList: deps.rules().companyList });

  /** Everything that changes state goes through here, one at a time. */
  function run<T>(task: () => Promise<T> | T): Promise<T> {
    const result = queue.then(async () => {
      const value = await task();
      const next = JSON.stringify(view());
      if (next !== published) {
        published = next;
        deps.changed();
      }
      return value;
    });
    queue = result.catch(() => undefined);
    return result;
  }

  function destination(dest: Dest | null): Destination {
    const exposure = devAccount ? (devAccount === 'company' ? 0.4 : 1) : (dest?.exposure ?? 1);
    return { exposure, accountType: devAccount ?? dest?.accountType ?? 'unknown', trainsOnInputs: exposure !== 0.4, retention: 'unknown' };
  }

  function risk(findings: readonly Finding[], dest: Dest | null) {
    const rules = deps.rules();
    const result = score(findings, destination(dest), { bands: rules.bands });
    const held = rules.holdUnknownTools && dest?.key === 'unknown' && findings.length > 0;
    return { score: result.score, band: held ? ('hold' as const) : result.band };
  }

  /** The judge's label lifts the risk, never lowers it. */
  function raised(risked: { score: number; band: Band }, label: JudgeLabel | null | undefined) {
    if (!label) return risked;
    const { bands } = deps.rules();
    const atLeast: Band = JUDGED_RISK >= bands.hold ? 'hold' : JUDGED_RISK >= bands.clean ? 'clean' : JUDGED_RISK >= bands.warn ? 'warn' : 'allow';
    return {
      score: Math.max(risked.score, JUDGED_RISK),
      band: BANDS.indexOf(atLeast) > BANDS.indexOf(risked.band) ? atLeast : risked.band,
    };
  }

  /** Starts asking about the current copy. Never awaited by anything the person waits for. */
  function consult(dest: Dest): void {
    const about = suspect;
    if (!about || about.answer || !deps.judge) return;
    about.tool = dest.name;
    about.answer = deps.judge(about.masked).then(
      (labels) => labels.filter((l) => l.confidence >= SURE).sort((a, b) => b.confidence - a.confidence)[0] ?? null,
      () => null,
    );
    void about.answer.then((label) => run(() => {
      about.label = label && { category: label.category, confidence: label.confidence };
      if (label && suspect === about) surface = { seq: ++seq, kind: 'caught' };
    }));
  }

  /** Records one paste, after the judge's answer when one is on its way. */
  function deliver(event: GuardEvent, about: Suspect | null, onlyIfJudged = false): void {
    let sent = false;
    const send = (label: JudgeLabel | null): void => {
      if (sent) return;
      sent = true;
      waiting.delete(asItIs);
      if (onlyIfJudged && !label) return;
      const risked = raised(event, label);
      store.add({ ts: Date.parse(event.ts), destination: event.destination.app, action: event.action, score: risked.score });
      deps.report({ ...event, ...risked, ...(label ? { judge: [{ category: label.category, confidence: label.confidence }] } : {}) });
    };
    const asItIs = (): void => send(null);
    if (about?.label !== undefined) send(about.label);
    else if (about?.answer) {
      waiting.add(asItIs);
      void about.answer.then(send);
    } else send(null);
  }

  /** A paste that would otherwise go unrecorded, because no pattern matched anything serious. */
  function unmatched(): void {
    const { dest, held } = state;
    if (!suspect || !dest || state.pausedUntil !== null || (held && held.severity !== 'low') || suspect.seen.has(dest.key)) return;
    consult(dest);
    if (!suspect.answer) return;
    suspect.seen.add(dest.key);
    const findings = card?.findings ?? [];
    deliver({
      kind: 'paste',
      destination: { app: dest.name, domain: dest.domain, accountType: dest.accountType },
      findings: findings.slice(0, 500).map((f) => ({ type: f.type, severity: f.severity })),
      ...risk(findings, dest),
      action: 'allowed',
      maskedPreview: suspect.masked.slice(0, 500),
      ts: new Date(now()).toISOString(),
    }, suspect, true);
  }

  function view(): GuardView {
    const rules = deps.rules();
    const { dest, held } = state;
    const shown = card && held && held.severity !== 'low' && card.filled === 0 ? card : null;
    const asCopied = shown ? risk(shown.findings, dest) : null;
    const sent = shown ? raised(risk(visible(shown.findings, shown.hidden), dest), suspect?.label) : null;
    return {
      pausedUntil: state.pausedUntil,
      clip: shown && asCopied && sent && {
        id: shown.id,
        items: maskable(shown.findings).map((f, i) => ({
          type: f.type,
          severity: f.severity,
          shown: f.value.length <= 28 ? f.value : `${f.value.slice(0, 14)}…${f.value.slice(-6)}`,
          placeholder: shown.placeholders[i] ?? '',
          hidden: shown.hidden.has(i),
        })),
        preview: shown.masked.slice(0, 2000),
        score: sent.score,
        asCopied: asCopied.score,
        band: sent.band,
        tool: dest?.name ?? null,
      },
      held: Boolean(shown && dest && state.originalUntil === null && asCopied?.band === 'hold'),
      companyTool: rules.companyTool?.name ?? null,
      judged: suspect?.label && suspect.tool ? {
        title: looksLike(suspect.label.category),
        score: raised(risk(card?.findings ?? [], dest), suspect.label).score,
        tool: suspect.tool,
      } : null,
      flash,
      surface,
    };
  }

  function record(kind: GuardEvent['kind'], dest: Dest, reason?: string): void {
    if (!card) return;
    const original = kind === 'exception';
    // "Cleaned" only when nothing that can be hidden went out: the server relies on it.
    const action = !original && card.hidden.size > 0 && card.hidden.size === maskable(card.findings).length ? 'cleaned' : 'allowed';
    const arrived = original ? card.findings : visible(card.findings, card.hidden);
    const sent = risk(arrived, dest);
    const salt = deps.rules().fingerprintSalt;
    const ts = now();
    deliver({
      kind,
      destination: { app: dest.name, domain: dest.domain, accountType: dest.accountType },
      findings: (action === 'cleaned' ? card.findings : arrived).slice(0, 500).map((f) => {
        const print = salt ? fingerprint(f, salt) : null;
        return { type: f.type, severity: f.severity, ...(print ? { fingerprint: print } : {}) };
      }),
      score: sent.score,
      band: sent.band,
      action,
      maskedPreview: card.preview.slice(0, 500),
      ...(reason ? { reason } : {}),
      ts: new Date(ts).toISOString(),
    }, suspect);
  }

  async function write(which: 'original' | 'masked'): Promise<void> {
    if (!card) return;
    if (which === 'masked') {
      await clipboard.write({ text: card.masked });
    } else {
      const kept = vault.load(card.id, now());
      if (kept) await clipboard.write(kept.original);
    }
  }

  async function apply(input: Input): Promise<void> {
    const result = step(state, input);
    state = result.state;
    for (const effect of result.effects) await perform(effect);
  }

  async function perform(effect: Effect): Promise<void> {
    switch (effect.type) {
      case 'write':
        return write(effect.which);
      case 'caught':
        surface = { seq: ++seq, kind: 'caught' };
        return;
      case 'alert':
        surface = { seq: ++seq, kind: effect.surface };
        return;
      case 'leave':
        surface = { seq: ++seq, kind: 'leave' };
        return;
      case 'filled':
        flash = { seq: ++seq, kind: 'filled', count: effect.count, score: 0 };
        return;
      case 'pasted':
        if (!card || !state.dest) return;
        consult(state.dest);
        record('paste', state.dest);
        if (card.hidden.size > 0 && card.filled === 0) {
          flash = { seq: ++seq, kind: 'pasted', count: card.hidden.size, score: risk(visible(card.findings, card.hidden), state.dest).score };
        }
        return;
      case 'forget':
        card = null;
        suspect = null;
        vault.purge(now());
        session = restoreSession(vault.placeholders(now()));
    }
  }

  /** A new text on the clipboard. */
  async function copied(content: Clipping, hash: string, fromAi: boolean): Promise<void> {
    const filled = fromAi ? fillBack(content.text, vault.placeholders(now())) : { text: content.text, count: 0 };
    const original: Clipping = filled.count > 0 ? { text: filled.text } : content;
    const findings = find(original.text);
    const patternless = filled.count === 0 && original.text.length > JUDGE_FROM_CHARS && ['low', 'medium'].includes(severityOf(findings));
    // Everything that can be hidden is, whatever the person later chooses to send.
    suspect = patternless ? { masked: cleaned(original.text, findings, allOf(findings), session).text, seen: new Set() } : null;
    if (findings.length === 0 && filled.count === 0) {
      card = null;
      return apply({ type: 'copy', hash, held: null, now: now() });
    }

    // A reply that was filled back stays on the clipboard as it came until the tool is left.
    const source = filled.count > 0 ? content.text : original.text;
    const sourceFindings = filled.count > 0 ? find(source) : findings;
    const masked = cleaned(source, sourceFindings, allOf(sourceFindings), session);
    const whole = cleaned(original.text, findings, allOf(findings), session);
    card = {
      id: randomUUID(), findings, hidden: allOf(findings), masked: masked.text,
      placeholders: whole.placeholders, preview: whole.text, filled: filled.count,
    };
    const map = Object.fromEntries(
      Object.entries(session.vault).filter(([p]) => masked.text.includes(p) || whole.text.includes(p)),
    );
    const expiresAt = now() + KEEP_MS;
    vault.save(card.id, { original, map }, expiresAt);
    return apply({
      type: 'copy',
      hash,
      held: {
        id: card.id, originalHash: hashOf(original.text), maskedHash: hashOf(masked.text),
        severity: severityOf(findings), expiresAt, filled: filled.count,
      },
      now: now(),
    });
  }

  async function remask(): Promise<void> {
    if (!card) return;
    const kept = vault.load(card.id, now());
    if (!kept) return;
    card.masked = cleaned(kept.original.text, card.findings, card.hidden, session).text;
    await apply({ type: 'choose', maskedHash: hashOf(card.masked) });
  }

  return {
    view,
    /** Every placeholder in use, so that a file's numbering carries on from here. */
    placeholders: (): Vault => ({ ...vault.placeholders(now()), ...session.vault }),
    /** Keeps a cleaned file's placeholders with ours. False if one already stands for something else. */
    reserve: (map: Vault): Promise<boolean> => run(() => {
      const clash = Object.entries(map).some(
        ([placeholder, value]) => (session.vault[placeholder] ?? value) !== value || (session.placeholders.get(value) ?? placeholder) !== placeholder,
      );
      if (clash) return false;
      if (Object.keys(map).length > 0) vault.save(randomUUID(), { original: { text: '' }, map }, now() + KEEP_MS);
      session = restoreSession({ ...session.vault, ...map });
      return true;
    }),
    /** Whether a copy is being held, so that paste keys need watching. */
    watchingPaste: (): boolean => state.pausedUntil === null && (state.held !== null || suspect !== null),

    tick: () => run(async () => {
      // Earlier originals have their own time limit, whatever is on the clipboard now.
      if (now() - purged >= PURGE_MS) {
        purged = now();
        vault.purge(purged);
      }
      await apply({ type: 'tick', now: now() });
      if (state.pausedUntil !== null) return;
      const front = await deps.foreground();
      const wasInAi = state.dest !== null;
      const rules = deps.rules();
      const found = front === 'self' ? null : classify(front, rules.trust, rules.companyTool);
      // Not knowing yet is not the same as not being an AI tool: change nothing.
      const unsure = front === 'self' || (!found && front.pending === true);
      const dest = unsure ? state.dest : found;
      // The clipboard first: a copy made in the tool just left still counts as from it.
      const content = await clipboard.read();
      const hash = hashOf(content.text);
      if (hash !== state.current) await copied(content, hash, wasInAi || dest !== null);
      if (!unsure) await apply({ type: 'focus', dest });
      if (!deps.detectsPaste) unmatched();
    }),

    paste: () => run(async () => {
      await apply({ type: 'paste', now: now() });
      unmatched();
    }),

    setHidden: (hidden: number[]) => run(async () => {
      if (!card) return;
      const count = maskable(card.findings).length;
      card.hidden = new Set(hidden.filter((i) => Number.isInteger(i) && i >= 0 && i < count));
      await remask();
    }),

    keepCleaned: () => run(async () => {
      if (!card) return;
      await apply({ type: 'keep-cleaned' });
      flash = { seq: ++seq, kind: 'ready', count: card.hidden.size, score: 0 };
    }),

    /** The cleaned text is in place but could not be pasted for the person. */
    ready: () => run(() => {
      if (card) flash = { seq: ++seq, kind: 'ready', count: card.hidden.size, score: 0 };
    }),

    allowOriginal: (reason: string) => run(async () => {
      const why = reason.trim().slice(0, 400);
      if (!why) throw new Error('A reason is needed');
      const { dest } = state;
      if (!card || !dest) return;
      await apply({ type: 'allow-original', now: now() });
      // The reason is typed by hand, so it is masked like any other text.
      record('exception', dest, mask(why, find(why)).text.slice(0, 500));
      flash = { seq: ++seq, kind: 'original', count: 0, score: 0 };
    }),

    /** Development only: score as if the tool were a company or a personal one. */
    scoreAs: (account: 'company' | 'personal' | null) => run(() => void (devAccount = account)),

    pause: (until: number) => run(async () => {
      await apply({ type: 'pause', until });
      suspect = null;
      surface = { seq: ++seq, kind: 'leave' };
    }),

    /** Before quitting: give the clipboard back. */
    stop: () => run(async () => {
      for (const send of [...waiting]) send();
      await apply({ type: 'pause', until: Number.MAX_SAFE_INTEGER });
    }),
  };
}

export type Guard = ReturnType<typeof createGuard>;

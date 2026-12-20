// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/renderer/App.tsx';
import { Settings } from '../src/renderer/Settings.tsx';
import type { HusshApi, Status, Summary } from '../src/shared/types.ts';
import type { AgentSetup, AgentView } from '../src/shared/agent.ts';
import { clip, doneFile, status, summary } from './view.ts';

const SETUP = {
  installed: false,
  settingsPath: 'C:\\Users\\demo\\.claude\\settings.json',
  backupPath: 'C:\\Users\\demo\\.claude\\settings.json.hussh-backup',
  addition: '{\n  "hooks": { "PreToolUse": [] }\n}',
};
let agentSetup: AgentSetup = SETUP;
let startup = { available: true, on: false };

/** A stand-in for the preload bridge, which needs Electron. */
function bridge(today: Summary = summary()) {
  const calls: unknown[][] = [];
  const record = (name: string) => async (...args: unknown[]) => void calls.push([name, ...args]);
  let listener: (status: Status) => void = () => {};
  const api: HusshApi = {
    isDev: true,
    blur: false,
    setHidden: record('setHidden'),
    paste: record('paste'),
    allowOriginal: record('allowOriginal'),
    openCompanyTool: record('openCompanyTool'),
    scoreAs: record('scoreAs'),
    summary: async () => today,
    status: async () => status(),
    onStatus: (l) => {
      listener = l;
      return () => {};
    },
    onOpen: () => () => {},
    dismissNotice: record('dismissNotice'),
    resize: () => {},
    setInteractive: (v) => void calls.push(['interactive', v]),
    settings: async () => ({ serverUrl: '', registered: false }),
    register: async () => ({ ok: true }),
    dropFiles: record('dropFiles'),
    chooseFiles: record('chooseFiles'),
    cancelDrop: record('cancelDrop'),
    resetDrop: record('resetDrop'),
    showInFolder: record('showInFolder'),
    dragOut: (id) => void calls.push(['dragOut', id]),
    openSettings: record('openSettings'),
    startup: async () => startup,
    setStartup: async (on) => {
      calls.push(['setStartup', on]);
      startup = { ...startup, on };
      return startup;
    },
    agentSetup: async () => agentSetup,
    installAgent: async () => {
      calls.push(['installAgent']);
      agentSetup = { ...agentSetup, installed: true };
      return agentSetup;
    },
    removeAgent: async () => {
      calls.push(['removeAgent']);
      agentSetup = { ...agentSetup, installed: false };
      return agentSetup;
    },
  };
  return { api, calls, push: (over: Partial<Status>) => act(async () => {
    // After the app has had its first answer, as in the real thing.
    await Promise.resolve();
    listener(status(over));
  }) };
}

const click = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole('button', { name })));
const open = () => click('Open Hussh');
const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  agentSetup = SETUP;
  startup = { available: true, on: false };
});

describe('island', () => {
  it('shows empty states, never made-up numbers', async () => {
    render(<App api={bridge().api} />);
    expect(await screen.findByText('no pastes yet')).toBeTruthy();
    await open();
    expect(screen.getByText('Nothing pasted yet')).toBeTruthy();
    tab('Drop zone');
    expect(screen.getByText('Drop a file before you upload it to AI · nothing leaves this laptop')).toBeTruthy();
    tab('Agents');
    expect(screen.getByText('No agent has called yet')).toBeTruthy();
  });

  it('shows today, Whispers progress and when the server was last reached', async () => {
    const today = summary({
      exposure: 41, pastes: 3, cleaned: 1, offline: true, syncedAt: new Date(2026, 11, 20, 14, 5).getTime(),
      destinations: [{ name: 'ChatGPT', pastes: 3, risk: 41 }],
      whispers: [{ asset: 'Demo payments', destination: 'chatgpt.com', shared: 2, total: 5, raised: false }],
    });
    render(<App api={bridge(today).api} />);
    expect(await screen.findByText('exposure 41')).toBeTruthy();
    await open();
    expect(screen.getByText('3 pastes · 1 cleaned')).toBeTruthy();
    expect(screen.getByText('ChatGPT · 3')).toBeTruthy();
    expect(screen.getByText('Demo payments')).toBeTruthy();
    expect(screen.getByText('2 of 5')).toBeTruthy();
    expect(screen.getByText(/last synced/i).textContent).toContain('05');
  });

  it('says what the context judge heard, in the banner and in the Clipboard tab', async () => {
    const fake = bridge();
    render(<App api={fake.api} />);
    const judged = { title: 'Looks like an acquisition', score: 60, tool: 'ChatGPT' };
    await fake.push({ judged, surface: { seq: 1, kind: 'caught' } });
    expect(screen.getByText('Looks like an acquisition')).toBeTruthy();
    await click('Review');
    expect(screen.getByText('Looks like an acquisition')).toBeTruthy();
    expect(screen.getByText('60')).toBeTruthy();
    expect(screen.getByText(/pasted into ChatGPT/i)).toBeTruthy();
    expect(screen.queryByText('Nothing caught')).toBeNull();
  });

  it('adds the judge’s label to a caught copy', async () => {
    const fake = bridge();
    render(<App api={fake.api} />);
    await fake.push({ clip: clip({ score: 60, band: 'clean', tool: 'ChatGPT' }), judged: { title: 'Looks like a legal matter', score: 60, tool: 'ChatGPT' }, surface: { seq: 1, kind: 'clipboard' } });
    expect(screen.getByText('Looks like a legal matter')).toBeTruthy();
  });

  it('shows a caught copy and reviews it with the same placeholder in list and preview', async () => {
    const fake = bridge();
    render(<App api={fake.api} />);
    await fake.push({ clip: clip(), surface: { seq: 1, kind: 'caught' } });
    expect(screen.getByText('Password or secret copied')).toBeTruthy();
    await click('Review');
    expect(screen.getByText(/→\s+\[SECRET_1\]/)).toBeTruthy();
    expect(screen.getByText('password=[SECRET_1]', { selector: 'pre' })).toBeTruthy();
    // No AI tool in front yet, so there is nowhere to paste and nothing to override.
    expect(screen.getByRole('button', { name: 'Copy cleaned' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Paste original with a reason' })).toBeNull();
    expect(fake.calls.filter(([n]) => n !== 'interactive')).toEqual([]);
    await click('Hide Password or secret');
    expect(fake.calls.at(-1)).toEqual(['setHidden', []]);
  });

  it('in an AI tool, pastes cleaned, opens the company tool, or asks why first', async () => {
    const fake = bridge();
    render(<App api={fake.api} />);
    await fake.push({ clip: clip({ tool: 'ChatGPT' }), companyTool: 'Company AI', surface: { seq: 1, kind: 'clipboard' } });
    await click('Paste cleaned');
    await click('Open in company AI');
    await click('Paste original with a reason');
    const confirm = screen.getByRole('button', { name: 'Allow original once' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'demo review' } });
    await click('Allow original once');
    expect(fake.calls.filter(([n]) => n !== 'interactive')).toEqual([['paste'], ['openCompanyTool'], ['allowOriginal', 'demo review']]);
  });

  it('says what just happened', async () => {
    const fake = bridge();
    render(<App api={fake.api} />);
    await fake.push({ flash: { seq: 1, kind: 'pasted', count: 2, score: 0 } });
    expect(screen.getByText('Pasted safely')).toBeTruthy();
    expect(screen.getByText('2 hidden')).toBeTruthy();
    await fake.push({ flash: { seq: 2, kind: 'filled', count: 2, score: 0 } });
    expect(screen.getByText('Filled back 2 values')).toBeTruthy();
    await fake.push({ flash: { seq: 3, kind: 'ready', count: 1, score: 0 } });
    expect(screen.getByText('press Ctrl+V')).toBeTruthy();
    await fake.push({ flash: { seq: 4, kind: 'original', count: 0, score: 0 } });
    expect(screen.getByText('Original for 60 s')).toBeTruthy();
    await fake.push({ flash: { seq: 5, kind: 'pasted', count: 1, score: 95 } });
    expect(screen.queryByText('Pasted safely')).toBeNull();
  });

  it('counts down a pause', async () => {
    const fake = bridge();
    render(<App api={fake.api} />);
    await fake.push({ pausedUntil: Date.now() + 14 * 60_000 - 500 });
    expect(screen.getByText('Paused · 14 min')).toBeTruthy();
  });

  it('counts one paste in the singular', async () => {
    render(<App api={bridge(summary({ exposure: 0, pastes: 1, cleaned: 1 })).api} />);
    await screen.findByText('exposure 0');
    await open();
    expect(screen.getByText('1 paste · 1 cleaned')).toBeTruthy();
  });

  it('shows a nudge from security and dismisses it on a click', async () => {
    const fake = bridge();
    render(<App api={fake.api} />);
    await fake.push({ notice: { id: 'n1', message: 'Use the company tool.', createdAt: '' } });
    expect(screen.getByText('Use the company tool.')).toBeTruthy();
    await click('Got it');
    expect(fake.calls).toContainEqual(['dismissNotice', 'n1']);
  });

  it('takes clicks only while the pointer is over the island', () => {
    const fake = bridge();
    const { container } = render(<App api={fake.api} />);
    const island = container.querySelector('.island') as HTMLElement;
    fireEvent.mouseEnter(island);
    fireEvent.mouseLeave(island);
    expect(fake.calls).toEqual([['interactive', true], ['interactive', false]]);
  });
});

describe('drop zone', () => {
  const file = new File(['x'], 'customers.csv');
  const drag = { dataTransfer: { types: ['Files'], files: [file] } };

  it('opens from the pill when a file is dragged over it, and takes the drop', async () => {
    const fake = bridge();
    render(<App api={fake.api} />);
    const pill = await screen.findByRole('button', { name: 'Open Hussh' });
    fireEvent.dragEnter(pill, drag);
    expect(screen.getByRole('tab', { name: 'Drop zone' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.drop(screen.getByTestId('island'), drag);
    expect(fake.calls).toContainEqual(['dropFiles', [file]]);
  });

  it('ignores dragged text', async () => {
    render(<App api={bridge().api} />);
    fireEvent.dragEnter(await screen.findByRole('button', { name: 'Open Hussh' }), { dataTransfer: { types: ['text/plain'], files: [] } });
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('offers a button for the keyboard', async () => {
    const fake = bridge();
    render(<App api={fake.api} />);
    await open();
    tab('Drop zone');
    await click('Choose file');
    expect(fake.calls).toContainEqual(['chooseFiles']);
  });

  it('shows progress while reading, with Cancel', async () => {
    const fake = bridge();
    render(<App api={fake.api} />);
    await open();
    tab('Drop zone');
    await fake.push({ drop: { phase: 'scanning', name: 'big.log', progress: 0.42, waiting: 2, recent: [] } });
    expect(screen.getByText('Reading big.log')).toBeTruthy();
    expect(screen.getByText('2 more waiting')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('42');
    await click('Cancel');
    expect(fake.calls).toContainEqual(['cancelDrop']);
  });

  it('shows before and after, what was found, and what was kept', async () => {
    const fake = bridge();
    render(<App api={fake.api} />);
    await open();
    tab('Drop zone');
    const done = doneFile({ note: 'Cleaned as text — layout not kept' });
    await fake.push({ drop: { phase: 'done', file: done, recent: [done, doneFile({ id: 'f0', name: 'old.txt', before: 95 })] } });
    expect(screen.getByText('100')).toBeTruthy();
    expect(screen.getByText('customers.hussh.csv')).toBeTruthy();
    expect(screen.getByText('8 × Email address')).toBeTruthy();
    expect(screen.getByText(done.kept)).toBeTruthy();
    expect(screen.getByText('Cleaned as text — layout not kept')).toBeTruthy();
    expect(screen.getByText('old.txt')).toBeTruthy();
    fireEvent.dragStart(screen.getByRole('button', { name: 'Drag cleaned file into AI' }));
    await click('Show in folder');
    await click('Drop another');
    expect(fake.calls).toEqual(expect.arrayContaining([['dragOut', 'f1'], ['showInFolder', 'f1'], ['resetDrop']]));
  });

  it('says plainly why a file was not taken', async () => {
    const fake = bridge();
    render(<App api={fake.api} />);
    await open();
    tab('Drop zone');
    await fake.push({ drop: { phase: 'error', name: 'photo.png', message: 'Hussh cannot read .png files', recent: [] } });
    expect(screen.getByRole('alert').textContent).toContain('Hussh cannot read .png files');
  });
});

describe('settings', () => {
  it('registers with what was typed and shows the server’s answer', async () => {
    const calls: string[][] = [];
    const api: HusshApi = {
      ...bridge().api,
      register: async (url, code) => {
        calls.push([url, code]);
        return { ok: false, error: 'wrong enrolment code' };
      },
    };
    render(<Settings api={api} />);
    fireEvent.change(screen.getByLabelText('Server address'), { target: { value: 'https://hussh.example.test' } });
    fireEvent.change(screen.getByLabelText('Enrolment code'), { target: { value: 'demo-code' } });
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Register this laptop' })));
    expect(calls).toEqual([['https://hussh.example.test', 'demo-code']]);
    expect(screen.getByRole('status').textContent).toBe('wrong enrolment code');
  });
});

describe('files on the island', () => {
  it('says a clean file is safe to upload as it is', async () => {
    const fake = bridge();
    render(<App api={fake.api} />);
    await open();
    tab('Drop zone');
    const file = doneFile({ outName: undefined, before: 0, after: 0, counts: [] });
    await fake.push({ drop: { phase: 'done', file, recent: [file] } });
    expect(screen.getByText('Nothing sensitive found, safe to upload as is')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Drag cleaned file into AI' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show in folder' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Drop another' })).toBeTruthy();
  });

  it('does not call a zip safe when part of it was not checked', async () => {
    const fake = bridge();
    render(<App api={fake.api} />);
    await open();
    tab('Drop zone');
    const file = doneFile({ outName: undefined, before: 0, after: 0, counts: [], unchecked: 2 });
    await fake.push({ drop: { phase: 'done', file, recent: [file] } });
    expect(screen.getByText('Nothing sensitive found in the files Hussh can read')).toBeTruthy();
    expect(screen.queryByText(/safe to upload/)).toBeNull();
  });

  it('counts files cleaned on Home, apart from pastes', async () => {
    render(<App api={bridge(summary({ exposure: 10, pastes: 2, cleaned: 1, filesCleaned: 3 })).api} />);
    await open();
    expect(await screen.findByText('2 pastes · 1 cleaned')).toBeTruthy();
    expect(screen.getByText('3 files cleaned')).toBeTruthy();
  });
});

const holding: AgentView = {
  state: 'listening', folder: 'payments-api', alert: true,
  log: [
    { ts: new Date(2026, 11, 20, 11, 42).getTime(), summary: 'read src/routes.ts', held: false },
    { ts: new Date(2026, 11, 20, 11, 43).getTime(), summary: 'read .env', held: true },
  ],
  held: { title: 'Held a read of .env', detail: '3 secrets inside.' },
};

describe('coding agents', () => {
  it('says so on the pill when something was just held, with the owl hushing', async () => {
    const fake = bridge();
    render(<App api={fake.api} />);
    await fake.push({ agent: holding });
    const pill = screen.getByRole('button', { name: 'Open Hussh' });
    expect(pill.textContent).toContain('Agent held');
    expect(pill.textContent).toContain('payments-api');
    expect(pill.querySelector('[data-mood="shush"]')).toBeTruthy();
    await fake.push({ agent: { ...holding, alert: false } });
    expect(screen.getByRole('button', { name: 'Open Hussh' }).textContent).toContain('Protected');
  });

  it('lists what the agent did and why something was held', async () => {
    const fake = bridge();
    render(<App api={fake.api} />);
    await fake.push({ agent: holding });
    await open();
    tab('Agents');
    expect(screen.getByText('Claude Code in payments-api')).toBeTruthy();
    expect(screen.getByText('Held a read of .env')).toBeTruthy();
    expect(screen.getByText(/3 secrets inside/)).toBeTruthy();
    expect(screen.getByText('read src/routes.ts').parentElement?.textContent).toContain('allowed');
    expect(screen.getByText('read .env').parentElement?.textContent).toContain('held');
    expect(screen.getByText('Listening on 127.0.0.1:47821')).toBeTruthy();
  });

  it('offers to set up, and says when nothing can be checked', async () => {
    const fake = bridge();
    render(<App api={fake.api} />);
    await open();
    tab('Agents');
    await click('Set up in Settings');
    expect(fake.calls).toContainEqual(['openSettings']);
    await fake.push({ agent: { ...holding, state: 'error', folder: null, log: [], held: null, alert: false } });
    expect(screen.getByText(/Another program is using port 47821/)).toBeTruthy();
  });

  it('installs only after showing what will change and being told to', async () => {
    const fake = bridge();
    render(<Settings api={fake.api} />);
    await screen.findByRole('button', { name: 'Install Agent Guard for Claude Code' });
    await click('Install Agent Guard for Claude Code');
    expect(fake.calls).not.toContainEqual(['installAgent']);
    expect(screen.getByTestId('addition').textContent).toContain('PreToolUse');
    expect(screen.getByText(/settings\.json\.hussh-backup/)).toBeTruthy();
    await click('Cancel');
    await click('Install Agent Guard for Claude Code');
    await click('Add to Claude Code');
    expect(fake.calls).toContainEqual(['installAgent']);
    await click('Remove Agent Guard');
    expect(fake.calls).toContainEqual(['removeAgent']);
  });

  it('will not offer to change a file it cannot read', async () => {
    agentSetup = { ...SETUP, problem: 'Hussh cannot read your settings.json as JSON, so it will not change it.' };
    render(<Settings api={bridge().api} />);
    expect(await screen.findByText(/will not change it/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Install Agent Guard for Claude Code' })).toBeNull();
  });
});

describe('start with Windows', () => {
  it('is off until ticked', async () => {
    const fake = bridge();
    render(<Settings api={fake.api} />);
    const box = (await screen.findByRole('checkbox', { name: 'Start Hussh when I sign in' })) as HTMLInputElement;
    expect(box.checked).toBe(false);
    await act(async () => void fireEvent.click(box));
    expect(fake.calls).toContainEqual(['setStartup', true]);
    expect(box.checked).toBe(true);
  });

  it('is not offered by a development build', async () => {
    startup = { available: false, on: false };
    render(<Settings api={bridge().api} />);
    await screen.findByRole('button', { name: 'Install Agent Guard for Claude Code' });
    expect(screen.queryByRole('checkbox', { name: 'Start Hussh when I sign in' })).toBeNull();
  });
});

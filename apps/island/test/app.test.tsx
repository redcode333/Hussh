// @vitest-environment jsdom
import { detect } from '@hussh/engine';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/renderer/App.tsx';
import { Settings } from '../src/renderer/Settings.tsx';
import type { CommitRequest, HusshApi, Status, Summary } from '../src/shared/types.ts';

const empty: Summary = { exposure: null, pastes: 0, cleaned: 0, destinations: [] };

/** A stand-in for the preload bridge, which needs Electron. The engine behind it is real. */
function bridge(summary: Summary = empty) {
  const calls = { commits: [] as CommitRequest[], interactive: [] as boolean[], dismissed: [] as string[] };
  let push: (status: Status) => void = () => {};
  const api: HusshApi = {
    isDev: true,
    analyze: async (text) => ({ findings: detect(text) }),
    commit: async (request) => {
      calls.commits.push(request);
      return { hidden: request.hidden.length };
    },
    summary: async () => summary,
    status: async () => ({ pausedUntil: null, notice: null }),
    onStatus: (listener) => {
      push = listener;
      return () => {};
    },
    onOpen: () => () => {},
    dismissNotice: async (id) => void calls.dismissed.push(id),
    resize: () => {},
    setInteractive: (v) => void calls.interactive.push(v),
    settings: async () => ({ serverUrl: '', registered: false }),
    register: async () => ({ ok: true }),
  };
  return { api, calls, push: (status: Status) => act(() => push(status)) };
}

const open = () => fireEvent.click(screen.getByRole('button', { name: 'Open Hussh' }));
const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
const tryIt = async (text: string, button: string) => {
  fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: button })));
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('island', () => {
  it('shows empty states, never made-up numbers', async () => {
    render(<App api={bridge().api} />);
    expect(await screen.findByText('no pastes yet')).toBeTruthy();
    open();
    expect(screen.getByText('Nothing pasted yet')).toBeTruthy();
    tab('Drop zone');
    expect(screen.getByText(/not built yet/)).toBeTruthy();
    tab('Agents');
    expect(screen.getByText(/not built yet/)).toBeTruthy();
  });

  it('shows real totals from the local store', async () => {
    const summary = { exposure: 41, pastes: 3, cleaned: 1, destinations: [{ name: 'Personal tool', pastes: 3, risk: 41 }] };
    render(<App api={bridge(summary).api} />);
    expect(await screen.findByText('exposure 41')).toBeTruthy();
    open();
    expect(screen.getByText('3 pastes · 1 cleaned')).toBeTruthy();
    expect(screen.getByText('Personal tool · 3')).toBeTruthy();
  });

  it('goes from a copy to caught, review, toggle and copy cleaned, and only then commits', async () => {
    const fake = bridge();
    render(<App api={fake.api} />);
    open();
    tab('Clipboard');
    await tryIt('mail demo.user@example.test password=not-a-real-pass', 'Try as a copy');
    expect(screen.getByText('Password or secret copied')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    expect(screen.getByText('[EMAIL_1]', { exact: false, selector: 'pre' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hide Email address' }));
    expect(fake.calls.commits).toEqual([]);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Copy with 1 hidden' })));
    expect(fake.calls.commits).toMatchObject([{ hidden: [1], destination: 'personal' }]);
    // The email is still in it, which is worth a warning, not a "safely".
    expect(screen.getByText('risk 50')).toBeTruthy();
  });

  it('says safe when everything was hidden', async () => {
    render(<App api={bridge().api} />);
    open();
    tab('Clipboard');
    await tryIt('mail demo.user@example.test', 'Check');
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Copy cleaned' })));
    expect(screen.getByText('Copied safely')).toBeTruthy();
    expect(screen.getByText('1 hidden')).toBeTruthy();
  });

  it('never says safe when a secret was left in, and the button says what it does', async () => {
    render(<App api={bridge().api} />);
    open();
    tab('Clipboard');
    await tryIt('password=not-a-real-pass', 'Check');
    fireEvent.click(screen.getByRole('button', { name: 'Hide Password or secret' }));
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Copy as is' })));
    expect(screen.queryByText('Copied safely')).toBeNull();
    expect(screen.getByText('Copied')).toBeTruthy();
    expect(screen.getByText('risk 95')).toBeTruthy();
    expect(document.querySelector('[data-mood="worried"]')).toBeTruthy();
  });

  it('counts one paste in the singular', async () => {
    render(<App api={bridge({ exposure: 0, pastes: 1, cleaned: 1, destinations: [] }).api} />);
    await screen.findByText('exposure 0');
    open();
    expect(screen.getByText('1 paste · 1 cleaned')).toBeTruthy();
  });

  it('shows a nudge from security and dismisses it on a click', async () => {
    const fake = bridge();
    render(<App api={fake.api} />);
    fake.push({ pausedUntil: null, notice: { id: 'n1', message: 'Use the company tool.', createdAt: '' } });
    expect(screen.getByText('Use the company tool.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(fake.calls.dismissed).toEqual(['n1']);
  });

  it('takes clicks only while the pointer is over the island', () => {
    const fake = bridge();
    const { container } = render(<App api={fake.api} />);
    const island = container.querySelector('.island') as HTMLElement;
    fireEvent.mouseEnter(island);
    fireEvent.mouseLeave(island);
    expect(fake.calls.interactive).toEqual([true, false]);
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

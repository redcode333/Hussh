// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App.tsx';
import { createApi } from '../src/api.ts';
import { fakeLlm, GOOD_KEY, type FakeLlm } from '../../../server/test/fake-llm.ts';
import { PASSWORD, serve, story } from './server.ts';

let web: Awaited<ReturnType<typeof serve>>;
beforeEach(async () => {
  web = await serve();
  await story(web);
  window.location.hash = '';
});
afterEach(async () => {
  cleanup();
  await web.stop();
});

const click = (name: RegExp | string, within_ = screen as Pick<typeof screen, 'getByRole'>) => fireEvent.click(within_.getByRole('button', { name }));
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const region = (name: string) => within(screen.getByRole('region', { name }));

async function signIn(page = '') {
  window.location.hash = page;
  render(<App api={createApi(web.browser)} />);
  await screen.findByLabelText('Admin password');
  type('Admin password', PASSWORD);
  click('Sign in');
  await screen.findByRole('navigation', { name: 'Watchtower' });
}
const go = async (name: RegExp) => {
  window.location.hash = (await screen.findByRole('link', { name })).getAttribute('href')!;
};

describe('signing in', () => {
  it('shows why a sign-in failed', async () => {
    render(<App api={createApi(web.browser)} />);
    await screen.findByLabelText('Admin password');
    type('Admin password', 'wrong password');
    click('Sign in');
    expect((await screen.findByRole('alert')).textContent).toContain('Wrong password');
  });

  it('signs out', async () => {
    await signIn();
    click('Sign out');
    await screen.findByLabelText('Admin password');
  });
});

describe('today', () => {
  it('shows the numbers, the barcode, the whispers map, the new tool and the cases', async () => {
    await signIn();
    await screen.findByText(/0 pastes were cleaned this week\. 2 cases need you/);
    expect(await screen.findByRole('img', { name: /4 clean as is, 0 cleaned, 1 held/ })).toBeTruthy();
    expect(screen.getByText('Each mark is 1 paste across 2 laptops')).toBeTruthy();
    await region('Whispers').findByText('4 of 5 · ChatGPT');
    await region('New AI tools').findByText('pdf.demo-tool.example.test');
    await region('Cases').findByText('payment-engine is almost fully described');
    expect(region('Cases').getByText('AWS key held before it was sent')).toBeTruthy();
    expect(document.body.textContent).not.toContain('DEMO-asha-laptop');
  });

  it('opens a case, sends a nudge and shows what the server recorded', async () => {
    await signIn();
    fireEvent.click(await screen.findByRole('button', { name: /AWS key held before it was sent/ }));
    await screen.findByText('Why this needs you');
    await screen.findByText(/key is \[KEY_1\]/);
    click('Send a friendly nudge');
    expect(await screen.findByText(/Nudge queued for their laptop/)).toBeTruthy();
    expect((await web.server.admin('GET', '/v1/cases?status=watching')).json().cases).toHaveLength(1);
  });

  it('asks for a reason before it shows who the person is', async () => {
    await signIn();
    fireEvent.click(await screen.findByRole('button', { name: /AWS key held before it was sent/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open investigation' }));
    expect((screen.getByRole('button', { name: 'Show who it is' }) as HTMLButtonElement).disabled).toBe(true);
    expect(document.body.textContent).not.toContain('DEMO-ravi-laptop');
    type(/Why do you need to know/, 'DEMO: the key has to be rotated');
    click('Show who it is');
    await screen.findByText(/DEMO-ravi-laptop/);
    const { events } = (await web.server.admin('GET', '/v1/audit/events?limit=1')).json();
    expect(events[0].data).toMatchObject({ action: 'open-investigation', note: 'DEMO: the key has to be rotated' });
  });

  it('writes the policy when unknown tools are to be held', async () => {
    await signIn();
    const toggle = await screen.findByRole('switch', { name: 'Hold pastes to unknown AI tools' });
    await waitFor(() => expect((toggle as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'));
    expect((await web.server.admin('GET', '/v1/policy')).json().holdUnknownTools).toBe(true);
  });

  it('can block coding agents on laptops where Hussh is not running', async () => {
    await signIn('#/policies');
    const toggle = await screen.findByRole('switch', { name: 'Block coding agents when Hussh is not running' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    click('Save policy');
    await screen.findByText(/Saved\. Laptops pick it up/);
    expect((await web.server.admin('GET', '/v1/policy')).json().failClosed).toBe(true);
  });

  it('shows an error with a way to try again when a panel cannot load', async () => {
    await signIn();
    await region('Cases').findByText('payment-engine is almost fully described');
    web.cut();
    click('This month');
    expect((await region('Exposure').findByRole('alert')).textContent).toContain('Cannot reach the server');
    expect(region('Exposure').getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('the other pages', () => {
  it('filters cases', async () => {
    await signIn('#/cases');
    await screen.findByText('payment-engine is almost fully described');
    type('Team', 'support');
    expect(screen.queryByText('payment-engine is almost fully described')).toBeNull();
    expect(screen.getByText('AWS key held before it was sent')).toBeTruthy();
    type('Status', 'closed');
    expect(screen.getByText('No cases match these filters.')).toBeTruthy();
  });

  it('verifies the audit chain and lists what happened', async () => {
    await signIn('#/audit');
    fireEvent.click(await screen.findByRole('button', { name: 'Verify chain' }));
    expect((await screen.findByRole('status')).textContent).toMatch(/Chain intact\. \d+ entries checked\. No broken entry\./);
    await region('Anchors').findByRole('table');
    await region('Recent entries').findByRole('table');
  });

  it('saves bands, threshold, company tool and a team override', async () => {
    await signIn('#/policies');
    await screen.findByLabelText('Warn from');
    type('Warn from', '30');
    type(/Whispers threshold/, '60');
    type('Company AI name', 'DEMO assistant');
    type('Company AI address', 'https://assistant.demo.example.test');
    type('Add an override for', 'support');
    click('Add override');
    type('support: hold unknown tools', 'on');
    click('Save policy');
    await screen.findByText(/Saved\. Laptops pick it up/);
    expect((await web.server.admin('GET', '/v1/policy')).json()).toMatchObject({
      bands: { warn: 30, clean: 51, hold: 80 }, whispersThreshold: 0.6,
      companyTool: { name: 'DEMO assistant', url: 'https://assistant.demo.example.test' },
      teams: { support: { holdUnknownTools: true } },
    });
  });

  it('shows why a policy was refused', async () => {
    await signIn('#/policies');
    await screen.findByLabelText('Warn from');
    type('Warn from', '90');
    click('Save policy');
    expect((await screen.findByRole('alert')).textContent).toContain('bands');
  });

  it('edits the trust registry and leaves unknown values unknown', async () => {
    await signIn('#/tools');
    const row = within(await screen.findByRole('group', { name: 'pdf.demo-tool.example.test' }));
    expect((row.getByLabelText('Trains on inputs') as HTMLSelectElement).value).toBe('unknown');
    fireEvent.change(row.getByLabelText('Retention'), { target: { value: '30 days (DEMO)' } });
    click('Save registry');
    await screen.findByText(/Saved/);
    const { entries } = (await web.server.admin('GET', '/v1/trust')).json();
    expect(entries.find((e: { match: string }) => e.match === 'pdf.demo-tool.example.test')).toMatchObject({
      retention: '30 days (DEMO)', trainsOnInputs: 'unknown', accountType: 'unknown', exposure: 1,
    });
  });

  it('shows the enrolment code', async () => {
    await signIn('#/settings');
    await screen.findByText('demo-enrolment-code');
    await go(/Whispers/);
    await screen.findByText(/one, two, three, four, five/);
  });
});

describe('LLM judge settings', () => {
  let llm: FakeLlm;
  beforeEach(async () => {
    llm = await fakeLlm();
  });
  afterEach(async () => {
    await llm.stop();
  });

  const form = () => region('LLM judge');
  const field = (label: RegExp | string) => form().getByLabelText(label) as HTMLInputElement;
  const open = async () => {
    await signIn('#/settings');
    await screen.findByLabelText('Provider');
  };
  const saveForm = async () => {
    click('Save judge', form());
    await form().findByText('Saved.');
  };

  it('offers Gemini first, with the defaults shown and nothing on', async () => {
    await open();
    expect([...(field('Provider') as unknown as HTMLSelectElement).options].map((o) => o.text))
      .toEqual(['Google Gemini', 'OpenAI-compatible (Groq, OpenRouter, LM Studio)', 'Anthropic', 'Ollama']);
    expect(field('Model').placeholder).toBe('gemini-flash-latest');
    expect(field('API key').type).toBe('password');
    expect(field('API key').placeholder).toBe('Not set');
    expect(form().getByRole('switch', { name: 'Enabled' }).getAttribute('aria-checked')).toBe('false');
  });

  it('saves the key, never shows it again, and tests the connection', async () => {
    await open();
    type('Base URL', llm.url);
    type('API key', GOOD_KEY);
    fireEvent.click(form().getByRole('switch', { name: 'Enabled' }));
    expect((form().getByRole('button', { name: 'Test connection' }) as HTMLButtonElement).disabled).toBe(true);
    await saveForm();
    expect(field('API key').value).toBe('');
    expect(field('API key').placeholder).toContain('••••wxyz');
    expect(document.body.innerHTML).not.toContain(GOOD_KEY);
    click('Test connection', form());
    await form().findByText(/^Connected: gemini-flash-latest answered in \d+ ms/);
    expect((await web.server.admin('GET', '/v1/settings/judge')).json()).toMatchObject({ enabled: true, apiKey: 'set' });
  });

  it('shows the exact error', async () => {
    await open();
    type('Base URL', llm.url);
    type('API key', GOOD_KEY);
    await saveForm();
    llm.state.mode = 'wrong-key';
    click('Test connection', form());
    expect((await form().findByRole('alert')).textContent).toBe('Bad API key: Invalid API key: [key]');
  });

  it('warns that a new provider needs its key again, and removes a key on request', async () => {
    await open();
    type('API key', GOOD_KEY);
    await saveForm();
    fireEvent.change(field('Provider'), { target: { value: 'anthropic' } });
    expect(field('Model').placeholder).toBe('claude-haiku-5-5');
    expect(form().getByText(/needs its key typed again/)).toBeTruthy();
    fireEvent.change(field('Provider'), { target: { value: 'gemini' } });
    click('Remove key', form());
    await form().findByPlaceholderText('Not set');
  });

  it('asks Ollama for no key', async () => {
    await open();
    fireEvent.change(field('Provider'), { target: { value: 'ollama' } });
    expect(form().queryByLabelText('API key')).toBeNull();
  });
});

describe('company words', () => {
  const rows = () => screen.queryAllByRole('row').slice(1).map((r) => r.textContent);

  it('adds typed terms with a category, shows the count, and removes one', async () => {
    await signIn();
    await go(/Company words/);
    await screen.findByText('No company words yet.');
    type('Terms, one per line', 'Northwind Labs\n\nProject Falcon, project\nAI');
    type('Category for these', 'customer');
    click('Add terms');
    await screen.findByText(/2 terms\. Last updated/);
    expect(screen.getByRole('status').textContent).toBe('Added 2. Not added (needs 3 letters or more, at most 3 words): AI');
    expect(rows()).toEqual([expect.stringContaining('Northwind LabsCustomer'), expect.stringContaining('Project FalconProject')]);

    click('Remove Northwind Labs');
    await screen.findByText(/1 term\. Last updated/);
  });

  it('takes a CSV file, with or without a heading, and quoted names', async () => {
    await signIn();
    await go(/Company words/);
    await screen.findByText('No company words yet.');
    const csv = new File(['term,category\r\n"Bluebird, Demo",codename\r\nAsha Verma Demo,person\r\nNimbus,\r\n'], 'words.csv');
    fireEvent.change(screen.getByLabelText('Add from a CSV file'), { target: { files: [csv] } });
    await screen.findByText(/3 terms\./);
    const words = (await web.server.admin('GET', '/v1/company-words')).json().terms;
    expect(words).toEqual([
      { term: 'Asha Verma Demo', category: 'person' },
      { term: 'Bluebird, Demo', category: 'codename' },
      { term: 'Nimbus', category: null },
    ]);
  });
});

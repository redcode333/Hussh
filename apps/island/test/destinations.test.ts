import { describe, expect, it } from 'vitest';
import { classify, type ForegroundWindow, type TrustEntry } from '../src/main/logic/guard/destinations.ts';

const win = (processName: string, title: string, url?: string): ForegroundWindow => ({
  title, name: processName, path: `C:\\Program Files\\x\\${processName}.exe`, ...(url ? { url } : {}),
});
const chrome = (title: string) => win('chrome', `${title} - Google Chrome`);
const entry = (match: string, name: string, over: Partial<TrustEntry> = {}): TrustEntry => ({
  match, name, accountType: 'unknown', exposure: 1, ...over,
});
const key = (w: ForegroundWindow, trust: TrustEntry[] = []) => classify(w, trust)?.key ?? null;

describe('AI destinations', () => {
  it.each([
    ['ChatGPT', 'chatgpt'], ['New chat - Claude', 'claude'], ['Google Gemini', 'gemini'], ['Microsoft Copilot', 'copilot'],
    ['Perplexity', 'perplexity'], ['DeepSeek - Into the Unknown', 'deepseek'], ['Poe - Fast AI Chat', 'poe'],
  ])('a browser tab titled "%s"', (title, expected) => {
    expect(key(chrome(title))).toBe(expected);
  });

  it.each(['ChatGPT', 'Claude', 'Copilot', 'Perplexity', 'Poe'])('the %s desktop app by process name', (app) => {
    expect(key(win(app, 'window'))).toBe(app.toLowerCase());
  });

  it.each(['Acme AI workspace', 'SomeGPT', 'Support chat', 'My Assistant'])('an unknown site titled "%s"', (title) => {
    expect(classify(chrome(title), [])).toMatchObject({ key: 'unknown', accountType: 'unknown', exposure: 1 });
  });

  it.each([
    chrome('Inbox - mail'), chrome('Chattanooga weather'), chrome('Email maintenance'),
    win('Code', 'claude.ts - demo - Visual Studio Code'), win('notepad', 'ChatGPT notes.txt - Notepad'),
    win('WindowsTerminal', 'chat assistant AI'),
  ])('not $title', (w) => {
    expect(classify(w, [])).toBeNull();
  });

  it('takes its terms from the trust registry', () => {
    const trust = [entry('claude.ai', 'Claude', { accountType: 'company', exposure: 0.4 })];
    expect(classify(chrome('Claude'), trust)).toMatchObject({ name: 'Claude', domain: 'claude.ai', accountType: 'company', exposure: 0.4 });
    expect(classify(chrome('ChatGPT'), trust)).toMatchObject({ accountType: 'unknown', exposure: 1 });
  });

  it('knows tools the registry adds, by name', () => {
    expect(classify(chrome('Grok'), [entry('grok.com', 'Grok')])).toMatchObject({ key: 'grok.com', domain: 'grok.com' });
  });

  it('knows the company tool from the policy', () => {
    const tool = { name: 'Acme Helper', url: 'https://helper.example.test/chat' };
    expect(classify(chrome('Acme Helper'), [], tool)).toMatchObject({
      name: 'Acme Helper', domain: 'helper.example.test', accountType: 'company', exposure: 0.4,
    });
  });

  it('matches the address when the system gives one', () => {
    expect(classify(win('Google Chrome', 'Trip plan', 'https://chatgpt.com/c/1'), [])?.key).toBe('chatgpt');
    expect(classify(win('Safari', 'Trip plan', 'https://notchatgpt.com/'), [])).toBeNull();
  });
});

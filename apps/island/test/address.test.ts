import { describe, expect, it } from 'vitest';
import { createAddressCache, originOf } from '../src/main/logic/guard/address.ts';
import { classify } from '../src/main/logic/guard/destinations.ts';
import { pollMs } from '../src/main/logic/guard/poll.ts';

const after = <T>(ms: number, value: T) => new Promise<T>((done) => setTimeout(() => done(value), ms));

describe('address bar text', () => {
  it.each([
    ['chatgpt.com/c/abc-123', 'https://chatgpt.com'],
    ['https://claude.ai/new?q=secret', 'https://claude.ai'],
    ['127.0.0.1:8080/path', 'https://127.0.0.1:8080'],
    ['how do i fix this', undefined],
    ['claude', undefined],
    ['file:///C:/demo/ai-page.html', undefined],
    ['', undefined],
  ])('%s keeps only the site: %s', (text, expected) => {
    expect(originOf(text)).toBe(expected);
  });
});

describe('a ChatGPT tab titled after the chat', () => {
  const tab = { name: 'Google Chrome', path: 'C:\\x\\chrome.exe', title: 'Debug auth error - Google Chrome' };

  it('is not recognised by its title', () => {
    expect(classify(tab, [])).toBeNull();
  });

  it('is detected as chatgpt.com by its address', async () => {
    const cache = createAddressCache(async () => 'chatgpt.com/c/abc');
    const { url } = await cache.lookup(1, tab.title);
    expect(classify({ ...tab, url: url! }, [])).toMatchObject({ name: 'ChatGPT', domain: 'chatgpt.com' });
  });
});

describe('address cache', () => {
  it('reads once per window and title', async () => {
    let reads = 0;
    const cache = createAddressCache(async () => `site${++reads}.example.test`);
    await cache.lookup(1, 'a');
    expect(await cache.lookup(1, 'a')).toEqual({ url: 'https://site1.example.test', pending: false });
    expect((await cache.lookup(1, 'b')).url).toBe('https://site2.example.test');
    expect((await cache.lookup(2, 'b')).url).toBe('https://site3.example.test');
  });

  it('gives up waiting after the timeout, then has the answer later without asking again', async () => {
    let reads = 0;
    const cache = createAddressCache(() => (reads++, after(60, 'chatgpt.com')), 20);
    expect(await cache.lookup(1, 'a')).toEqual({ pending: true });
    expect(await cache.lookup(1, 'a')).toEqual({ pending: true });
    await after(80, null);
    expect(await cache.lookup(1, 'a')).toEqual({ url: 'https://chatgpt.com', pending: false });
    expect(reads).toBe(1);
  });

  it('treats a failed read as no address', async () => {
    const cache = createAddressCache(async () => Promise.reject(new Error('gone')));
    expect(await cache.lookup(1, 'a')).toEqual({ pending: false });
  });
});

describe('how often to look', () => {
  it('is faster while a sensitive copy is held', () => {
    expect(pollMs(true)).toBe(100);
    expect(pollMs(false)).toBe(300);
  });
});

describe('a site nobody has checked', () => {
  const tab = { name: 'Google Chrome', path: 'C:\\x\\chrome.exe', title: 'DEMO chat - Google Chrome', url: 'https://pdf.demo-tool.example.test' };

  it('is reported with its address, so that it shows up as a new tool', () => {
    expect(classify(tab, [])).toMatchObject({ key: 'unknown', domain: 'pdf.demo-tool.example.test' });
  });

  it('stays unknown after the server has listed it as unknown', () => {
    const listed = [{ match: 'pdf.demo-tool.example.test', name: 'pdf.demo-tool.example.test', accountType: 'unknown' as const, exposure: 1 as const, source: 'seen on a laptop' }];
    expect(classify(tab, listed)).toMatchObject({ key: 'unknown', domain: 'pdf.demo-tool.example.test' });
    expect(classify({ ...tab, title: 'Upload - Google Chrome' }, listed)).toMatchObject({ key: 'unknown' });
    expect(classify(tab, [{ ...listed[0]!, accountType: 'company', exposure: 0.4 }])).toMatchObject({ key: 'pdf.demo-tool.example.test', exposure: 0.4 });
  });
});

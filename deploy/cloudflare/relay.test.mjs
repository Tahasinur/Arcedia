// Run with `node --test deploy/cloudflare` (part of `npm test`).
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import relay from './relay.js';

const env = { RENDER_SITE: 'https://site.test', WEB_PROXY_KEY: 'secret' };
const realFetch = globalThis.fetch;

/** Sends one visit through the relay: returns the answer, and the request that reached the site. */
async function visit(path, { init, answer = new Response('page'), settings = env } = {}) {
  let sent;
  globalThis.fetch = async (input, options) => {
    sent = new Request(input, options);
    return answer;
  };
  const response = await relay.fetch(new Request(`https://pages.test${path}`, init), settings);
  return { response, sent };
}

describe('Cloudflare relay', () => {
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('asks the site for the same page, and never another host', async () => {
    const { sent } = await visit('/en/search?q=a%20b');
    assert.equal(sent.url, 'https://site.test/en/search?q=a%20b');
    assert.equal(sent.redirect, 'manual');
    for (const path of ['//evil.test/x', '/\\evil.test/x', '/@evil.test'])
      assert.equal(new URL((await visit(path)).sent.url).host, 'site.test');
  });

  it('names the visitor itself, whatever the visitor claims', async () => {
    const init = {
      headers: {
        'cf-connecting-ip': '203.0.113.7',
        'x-client-ip': '6.6.6.6',
        'x-web-key': 'guess',
        'x-relay-origin': 'https://evil.test',
      },
    };
    const { sent } = await visit('/en', { init });
    assert.equal(sent.headers.get('x-client-ip'), '203.0.113.7');
    assert.equal(sent.headers.get('x-web-key'), 'secret');
    assert.equal(sent.headers.get('x-relay-origin'), 'https://pages.test');
    const bare = await visit('/en', { init, settings: { RENDER_SITE: env.RENDER_SITE } });
    assert.equal(bare.sent.headers.has('x-client-ip'), false);
    assert.equal(bare.sent.headers.has('x-web-key'), false);
    assert.equal(bare.sent.headers.has('x-relay-origin'), false);
  });

  it('passes forms on, and keeps other sites recognisable', async () => {
    const post = async (origin) =>
      (await visit('/api/x', { init: { method: 'POST', body: '{"a":1}', headers: { origin } } }))
        .sent;
    const own = await post('https://pages.test');
    assert.deepEqual([own.method, await own.text()], ['POST', '{"a":1}']);
    assert.equal(own.headers.get('origin'), 'https://site.test');
    assert.equal((await post('https://evil.test')).headers.get('origin'), 'https://evil.test');
  });

  it('keeps visitors on this address after a redirect, with their cookies', async () => {
    const go = async (location) => {
      const headers = new Headers({ location });
      headers.append('set-cookie', 'a=1');
      headers.append('set-cookie', 'b=2');
      const answer = new Response(null, { status: 307, headers });
      return (await visit('/', { answer })).response;
    };
    const own = await go('https://site.test/en?x=1');
    assert.deepEqual([own.status, own.headers.get('location')], [307, 'https://pages.test/en?x=1']);
    assert.deepEqual(own.headers.getSetCookie(), ['a=1', 'b=2']);
    const exactOrigin = await go('https://site.test');
    assert.equal(exactOrigin.headers.get('location'), 'https://pages.test');
    const refSent = (
      await visit('/api/x', {
        init: { method: 'POST', headers: { referer: 'https://pages.test/en/cart' } },
      })
    ).sent;
    assert.equal(refSent.headers.get('referer'), 'https://site.test/en/cart');
    for (const other of ['/en', 'https://site.test.evil.test/', 'https://accounts.google.com/x'])
      assert.equal((await go(other)).headers.get('location'), other);
  });

  it('says so when the site cannot be reached', async () => {
    globalThis.fetch = () => Promise.reject(new Error('down'));
    const response = await relay.fetch(new Request('https://pages.test/en'), env);
    assert.equal(response.status, 502);
  });
});

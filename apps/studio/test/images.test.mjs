import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { generateStill, stillModel } from '../lib/images.mjs';

const tmp = await mkdtemp(path.join(os.tmpdir(), 'studio-images-'));
test.after(() => rm(tmp, { recursive: true, force: true }));
const PNG = Buffer.from('fake-png-bytes');
const cfg = { image: { provider: 'openai', key: 'k', base: 'https://relay.example/v1', model: 'gpt-image-2.5-flare', size: '1024x1536' }, minimax: { key: 'm', base: 'https://mm.example' } };
const ok = json => ({ ok: true, status: 200, json: async () => json, arrayBuffer: async () => PNG });

test('openai provider: a plain shot calls /images/generations with model, size and a no-logo hint', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => { calls.push({ url, opts }); return ok({ data: [{ b64_json: PNG.toString('base64') }] }); };
  const out = path.join(tmp, 'a', 's1.png');
  await generateStill({ prompt: 'a gym at night', out, fetchImpl, cfg });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://relay.example/v1/images/generations');
  const body = JSON.parse(calls[0].opts.body);
  assert.equal(body.model, 'gpt-image-2.5-flare');
  assert.equal(body.size, '1024x1536');
  assert.match(body.prompt, /^a gym at night.*no text, logos or brand marks/);
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer k');
  assert.deepEqual(await readFile(out), PNG);
});

test('openai provider: a character shot sends the presenter photo to /images/edits; a relative result url is fetched from the relay with the key', async () => {
  const ref = path.join(tmp, 'presenter.jpg');
  await writeFile(ref, Buffer.from('jpeg'));
  const calls = [];
  const fetchImpl = async (url, opts = {}) => { calls.push({ url, opts }); return calls.length === 1 ? ok({ data: [{ url: '/v1/files/abc/content' }] }) : ok({}); };
  const out = path.join(tmp, 'b', 's2.png');
  await generateStill({ prompt: 'she lifts a dumbbell', referenceFile: ref, character: true, out, fetchImpl, cfg });
  assert.equal(calls[0].url, 'https://relay.example/v1/images/edits');
  const form = calls[0].opts.body;
  assert.ok(form instanceof FormData);
  assert.equal(form.get('model'), 'gpt-image-2.5-flare');
  assert.match(form.get('prompt'), /same person as in the reference photo/);
  assert.ok(form.get('image'));
  assert.equal(calls[1].url, 'https://relay.example/v1/files/abc/content');
  assert.equal(calls[1].opts.headers.Authorization, 'Bearer k');
  assert.deepEqual(await readFile(out), PNG);
});

test('openai provider: a missing key or an empty answer is a readable error, and nothing is retried', async () => {
  let n = 0;
  const fetchImpl = async () => { n++; return { ok: false, status: 402, json: async () => ({ error: { message: 'insufficient balance' } }) }; };
  await assert.rejects(generateStill({ prompt: 'x', out: path.join(tmp, 'c.png'), fetchImpl, cfg }), /gpt-image-2\.5-flare 没有返回图片：insufficient balance/);
  assert.equal(n, 1);
  await assert.rejects(generateStill({ prompt: 'x', out: path.join(tmp, 'd.png'), fetchImpl, cfg: { ...cfg, image: { ...cfg.image, key: '' } } }), /OPENAI_API_KEY 未配置/);
});

test('minimax provider still works and the label follows the provider', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => { calls.push(url); return calls.length === 1 ? ok({ data: { image_urls: ['https://cdn.example/x.jpg'] } }) : ok({}); };
  await generateStill({ prompt: 'x', out: path.join(tmp, 'e.jpg'), fetchImpl, cfg: { ...cfg, image: { ...cfg.image, provider: 'minimax' } } });
  assert.equal(calls[0], 'https://mm.example/v1/image_generation');
  assert.equal(stillModel(cfg.image), 'gpt-image-2.5-flare');
  assert.equal(stillModel({ provider: 'minimax' }), 'MiniMax image-01');
});

test('the image key is never a system-wide OPENAI_API_KEY sent to a relay', async () => {
  const { imageConfig } = await import('../lib/env.mjs');
  const relay = imageConfig({ OPENAI_API_KEY: 'sys', OPENAI_IMAGE_BASE_URL: 'https://relay.example/v1' });
  assert.equal(relay.key, '');
  assert.equal(relay.provider, 'minimax');
  assert.equal(imageConfig({ OPENAI_API_KEY: 'sys', OPENAI_IMAGE_BASE_URL: 'https://relay.example/v1', OPENAI_IMAGE_API_KEY: 'relay' }).key, 'relay');
  const official = imageConfig({ OPENAI_API_KEY: 'sys' });
  assert.equal(official.key, 'sys');
  assert.equal(official.base, 'https://api.openai.com/v1');
});

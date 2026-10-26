// Storyboard stills. Two providers, chosen by IMAGE_PROVIDER (see config.image):
//  - openai:  an OpenAI-compatible Images API (default model gpt-image-2.5-flare, also through a relay). A character shot
//             sends the presenter photo to /images/edits so the same person appears in every still.
//  - minimax: MiniMax image-01 (pay-as-you-go key, same account as H3) with the photo as a subject reference.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from './env.mjs';

const mime = f => ({ '.png': 'image/png', '.webp': 'image/webp' }[path.extname(f).toLowerCase()] || 'image/jpeg');
const SAME_PERSON = ' She is the same person as in the reference photo: same face, hair and age.';
// gpt-image models like to print small chest logos that look like real sportswear brands
const PLAIN = ' Plain clothing with no text, logos or brand marks.';

/** Which model the stills use, for labels in the UI and the health check. */
export const stillModel = (c = config.image) => (c.provider === 'openai' ? c.model : 'MiniMax image-01');

/** One portrait image. Returns { file }. Throws a readable error; never retries (each call is billed). */
export async function generateStill({ prompt, referenceFile = null, character = false, out, fetchImpl = fetch, cfg = config }) {
  const withRef = Boolean(character && referenceFile);
  const text = String(prompt).slice(0, 1400) + (withRef ? SAME_PERSON : '');
  const bytes = cfg.image.provider === 'openai'
    ? await openaiImage({ text: text + PLAIN, referenceFile: withRef ? referenceFile : null, c: cfg.image, fetchImpl })
    : await minimaxImage({ text, referenceFile: withRef ? referenceFile : null, c: cfg.minimax, fetchImpl });
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, bytes);
  return { file: out };
}

async function openaiImage({ text, referenceFile, c, fetchImpl }) {
  if (!c.key) throw new Error('OPENAI_API_KEY 未配置（写入 apps/studio/.env.local）');
  const headers = { Authorization: `Bearer ${c.key}` };
  let res;
  if (referenceFile) {
    const form = new FormData();
    for (const [k, v] of [['model', c.model], ['prompt', text], ['size', c.size], ['n', '1']]) form.append(k, v);
    form.append('image', new Blob([await readFile(referenceFile)], { type: mime(referenceFile) }), path.basename(referenceFile));
    res = await fetchImpl(`${c.base}/images/edits`, { method: 'POST', headers, body: form, signal: AbortSignal.timeout(300_000) });
  } else {
    res = await fetchImpl(`${c.base}/images/generations`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: c.model, prompt: text, size: c.size, n: 1 }), signal: AbortSignal.timeout(300_000),
    });
  }
  const json = await res.json().catch(() => ({}));
  const d = json.data?.[0];
  if (d?.b64_json) return Buffer.from(d.b64_json, 'base64');
  if (!d?.url) throw new Error(`${c.model} 没有返回图片：${json.error?.message || `HTTP ${res.status}`}`);
  const img = await fetchImpl(new URL(d.url, `${c.base}/`).href, { headers: d.url.startsWith('http') ? {} : headers, signal: AbortSignal.timeout(120_000) });
  if (!img.ok) throw new Error(`下载分镜图失败 HTTP ${img.status}`);
  return Buffer.from(await img.arrayBuffer());
}

async function minimaxImage({ text, referenceFile, c, fetchImpl }) {
  if (!c.key) throw new Error('MINIMAX_API_KEY 未配置（写入 apps/studio/.env.local）');
  const body = { model: 'image-01', prompt: text, aspect_ratio: '9:16', response_format: 'url', n: 1, prompt_optimizer: false };
  if (referenceFile) body.subject_reference = [{ type: 'character', image_file: `data:${mime(referenceFile)};base64,${(await readFile(referenceFile)).toString('base64')}` }];
  const res = await fetchImpl(`${c.base}/v1/image_generation`, {
    method: 'POST', headers: { Authorization: `Bearer ${c.key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(180_000),
  });
  const json = await res.json().catch(() => ({}));
  const url = json.data?.image_urls?.[0];
  if (!url) throw new Error(`image-01 没有返回图片：${json.base_resp?.status_msg || `HTTP ${res.status}`}`);
  const img = await fetchImpl(url, { signal: AbortSignal.timeout(120_000) });
  if (!img.ok) throw new Error(`下载分镜图失败 HTTP ${img.status}`);
  return Buffer.from(await img.arrayBuffer());
}

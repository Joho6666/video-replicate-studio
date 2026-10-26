import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const STUDIO_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPO_DIR = path.resolve(STUDIO_DIR, '..', '..');
export const CRAWLER_DIR = path.join(REPO_DIR, 'apps', 'media-crawler');
export const DATA_DIR = process.env.STUDIO_DATA_DIR || path.join(STUDIO_DIR, 'data');

function parseEnvFile(file) {
  if (!file || !existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

/** process.env > apps/studio/.env.local > AVD_ENV_FILE (only non-empty values count). */
export function loadEnv() {
  const local = parseEnvFile(path.join(STUDIO_DIR, '.env.local'));
  const linkedPath = process.env.AVD_ENV_FILE || local.AVD_ENV_FILE;
  // Relative paths are resolved from apps/studio so an unzipped package works anywhere.
  const linked = parseEnvFile(linkedPath && path.resolve(STUDIO_DIR, linkedPath));
  const env = {};
  for (const source of [linked, local, process.env]) {
    for (const [k, v] of Object.entries(source)) if (v !== undefined && v !== '') env[k] = v;
  }
  return env;
}

export const env = loadEnv();

function which(names) {
  const dirs = (process.env.PATH || '').split(path.delimiter);
  for (const dir of dirs) for (const name of names) {
    const candidate = path.join(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

const bundled = name => [path.join(REPO_DIR, 'tools', 'ffmpeg', `${name}.exe`), path.join(REPO_DIR, 'tools', 'ffmpeg', name)].find(existsSync) || null;
const configured = p => (p ? (path.isAbsolute(p) ? p : path.resolve(STUDIO_DIR, p)) : null);
const usable = p => (p && existsSync(p) ? p : null);

export const tools = {
  ffmpeg: usable(configured(env.FFMPEG_PATH)) || bundled('ffmpeg') || which(['ffmpeg.exe', 'ffmpeg']),
  ffprobe: usable(configured(env.FFPROBE_PATH)) || bundled('ffprobe') || which(['ffprobe.exe', 'ffprobe']),
  // person-swap composite (all optional; scripts/py/person_swap.py needs python + opencv + numpy + onnxruntime)
  python: usable(configured(env.PYTHON_PATH)) || which(['python.exe', 'python3', 'python']),
  rife: usable(configured(env.RIFE_PATH)),                 // rife-ncnn-vulkan(.exe); frame interpolation 15 -> 25/30 fps
  realesrgan: usable(configured(env.REALESRGAN_PATH)),     // realesrgan-ncnn-vulkan(.exe); AI upscaling
  rvmModel: usable(configured(env.RVM_MODEL)),             // rvm_mobilenetv3_fp32.onnx; person matting
  crawlerPython: [path.join(CRAWLER_DIR, '.venv', 'Scripts', 'python.exe'), path.join(CRAWLER_DIR, '.venv', 'bin', 'python')].find(existsSync) || null,
};

const OPENAI_OFFICIAL = 'https://api.openai.com/v1';
function imageConfig(e = env) {
  const base = (e.OPENAI_IMAGE_BASE_URL || OPENAI_OFFICIAL).replace(/\/$/, '');
  const key = e.OPENAI_IMAGE_API_KEY || (base === OPENAI_OFFICIAL ? e.OPENAI_API_KEY || '' : '');
  return { provider: (e.IMAGE_PROVIDER || (key ? 'openai' : 'minimax')).toLowerCase(), key, base, model: e.OPENAI_IMAGE_MODEL || 'gpt-image-2.5-flare', size: e.OPENAI_IMAGE_SIZE || '1024x1536' };
}
export { imageConfig };

export const config = {
  port: Number(env.STUDIO_PORT || 3300),
  analyzeMaxSec: Math.min(Math.max(Number(env.ANALYZE_MAX_SEC || 60), 10), 180),
  deepseek: { key: env.DEEPSEEK_API_KEY || '', base: (env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, ''), model: env.DEEPSEEK_MODEL || 'deepseek-flash' },
  tikhub: { key: env.TIKHUB_API_KEY || '', base: (env.TIKHUB_BASE_URL || 'https://api.tikhub.io').replace(/\/$/, '') },
  // H3 needs a pay-as-you-go key; mainland accounts use api.minimaxi.com, global ones api.minimax.io.
  minimax: { key: env.MINIMAX_API_KEY || '', base: (env.MINIMAX_BASE_URL || 'https://api.minimaxi.com').replace(/\/$/, ''), model: env.MINIMAX_VIDEO_MODEL || 'MiniMax-H3' },
  // Storyboard stills: 'openai' (OpenAI-compatible Images API, also via a relay) or 'minimax' (image-01).
  // Its own key (OPENAI_IMAGE_API_KEY): a system-wide OPENAI_API_KEY is only used against api.openai.com itself, never sent to a relay.
  image: imageConfig(),
  // Wan 3.0 (Alibaba DashScope, async video generation).
  wan: { key: env.WAN_API_KEY || '', base: (env.WAN_BASE_URL || 'https://dashscope.aliyuncs.com').replace(/\/$/, ''), model: env.WAN_VIDEO_MODEL || 'wan3.0-video' },
  // Seedance 2.5 through the aicost.me relay (OpenAI-style /v1/videos). SEEDANCE_KEY_FOR picks which of the user's tokens carries the model.
  seedance: { key: env['SEEDANCE_API_KEY_' + (env.SEEDANCE_KEY_FOR || '2')] || env.SEEDANCE_API_KEY || '', base: (env.SEEDANCE_BASE_URL || 'https://www.aicost.me').replace(/\/$/, ''), model: env.SEEDANCE_VIDEO_MODEL || 'seedance2.5-dd-720p' },
  // MOSI (模思智能): soundtrack transcription and timed voice-over.
  moss: { key: env.MOSS_API_KEY || '', base: (env.MOSS_BASE_URL || 'https://api.mosi.cn').replace(/\/$/, ''), ttsModel: env.MOSS_TTS_MODEL || 'moss-tts-1.5-flash' },
};

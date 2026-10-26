// Grey-box motion reference for Seedance: the people in a shot window become smooth grey mannequins (RVM matte), the background stays.
// usage: node scripts/greybox.mjs <jobId> <shotId>[,<shotId>...] [--lead 1]   → data/jobs/<job>/edit-src/greybox-S01+S02.mp4 (+ .json)
// --lead N prepends N s of the frozen first frame: Seedance spends the first ~0.3–0.6 s of a take morphing the grey mannequins into
// people (ghosting), so that happens inside the lead and the lead is trimmed off afterwards (task.lead → clip in-point).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { STUDIO_DIR, tools } from '../lib/env.mjs';
import { env } from '../lib/env.mjs';
import { jobDir, loadJob } from '../lib/jobs.mjs';
import { loadBoard } from '../lib/board.mjs';

const [jobId, list] = process.argv.slice(2);
const li = process.argv.indexOf('--lead');
const lead = li > 0 ? Number(process.argv[li + 1]) || 0 : 0;
if (!jobId || !list) { console.log('usage: node scripts/greybox.mjs <jobId> <shotId>[,<shotId>...]'); process.exit(1); }
const job = await loadJob(jobId);
const board = await loadBoard(job);
const shots = list.split(',').map(id => board.shots.find(s => s.id === id) || (() => { throw new Error(`没有镜头 ${id}`); })());
const start = Math.min(...shots.map(s => s.start)), end = Math.max(...shots.map(s => s.end));
const work = path.join(os.tmpdir(), `greybox-${jobId}`);
rmSync(work, { recursive: true, force: true });
for (const d of ['f', 'm', 'o']) mkdirSync(path.join(work, d), { recursive: true });
const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'] });

run(tools.ffmpeg, ['-v', 'error', '-y', '-ss', String(start), '-t', String(end - start), '-i', path.join(jobDir(job.id), job.media.video), '-vf', 'fps=24', path.join(work, 'f', '%04d.png')]);
const n = readdirSync(path.join(work, 'f')).length;
run(tools.python, [path.join(STUDIO_DIR, 'scripts', 'py', 'person_swap.py'), 'matte', path.join(work, 'f'), '%04d.png', String(n), path.join(work, 'm'), '--model', tools.rvmModel || env.RVM_MODEL]);
run(tools.python, [path.join(STUDIO_DIR, 'scripts', 'py', 'greybox.py'), work]);
const out = path.join(jobDir(job.id), 'edit-src', `greybox-${shots.map(s => s.id).join('+')}.mp4`);
mkdirSync(path.dirname(out), { recursive: true });
run(tools.ffmpeg, ['-v', 'error', '-y', '-framerate', '24', '-i', path.join(work, 'o', '%05d.png'), ...(lead ? ['-vf', `tpad=start_duration=${lead}:start_mode=clone`] : []), '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', out]);
writeFileSync(out.replace(/\.mp4$/, '.json'), JSON.stringify({ lead, start, end }));
rmSync(work, { recursive: true, force: true });
console.log('ok', out);

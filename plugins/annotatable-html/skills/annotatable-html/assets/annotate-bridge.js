#!/usr/bin/env node
/*!
 * annotate-bridge.js: OPTIONAL local helper that removes the copy-paste step
 * for annotate.js pages. Zero dependencies (Node's http + fs + child_process).
 *
 * It does three things, all on your machine:
 *   1. Serves this folder over http://127.0.0.1:<port> (so the page can talk to it).
 *   2. Runs `claude -p` (your Claude Code subscription) or `codex exec` (your Codex login) to
 *      answer a question, streaming the answer text back to the page as it is written.
 *   3. Writes the finished answer into "<base>-threads.js" itself; the model only writes the
 *      answer, it never reads or edits the threads file (that used to cost most of the time).
 *
 * USAGE:  cd into the folder that holds your .html doc, then:
 *           node annotate-bridge.js
 *         Open the printed URL (http://127.0.0.1:4317/<your>.html), NOT file://.
 *         If the bridge isn't running, the page silently falls back to the
 *         self-contained "Copy questions for Claude" button.
 *
 * LINK:   node annotate-bridge.js --link <path/to/doc.html> <source-folder>
 *         Links a doc to the folder it was built from, so answers can check it. Works whether
 *         or not a bridge is running; prints the result and exits non-zero on failure.
 *
 * Auth note: uses whatever `claude` / `codex` is logged into. If ANTHROPIC_API_KEY is set in
 * your environment `claude` would use the API instead of the subscription, so this script
 * unsets it for the child process.
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync, execFileSync } = require('child_process');

const expandHome = p => p.replace(/^~(?=$|\/)/, os.homedir());
// `--link <doc> <dir>`: a doc given as a path sets the folder to work in, so no `cd` is needed.
const LINK = (() => { const i = process.argv.indexOf('--link'); return i < 0 ? null : { doc: process.argv[i + 1], dir: process.argv[i + 2] }; })();
if (LINK && LINK.doc && /[\\/]/.test(LINK.doc)) { try { process.chdir(path.dirname(path.resolve(expandHome(LINK.doc)))); } catch (e) {} }
const ROOT = process.cwd();
const PREFERRED = Number(process.env.ANNOT_PORT || (process.argv.find(a => /^\d+$/.test(a))) || 4317);
const MIME = { '.html': 'text/html; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.woff2': 'font/woff2' };
const ANSWER_TIMEOUT_MS = 4 * 60 * 1000;

// A doc's base name: "name" in the docs folder, or "@mount/name" inside a mounted project folder
// (a link in the docs folder named "@mount" that points at that project's doc folder).
const safeBase = b => typeof b === 'string' && /^(@[A-Za-z0-9._-]+\/)?[A-Za-z0-9._-]+$/.test(b) && !b.includes('..');
// A doc is "<base>.md" (content only, rendered through the shared kit) or a legacy "<base>.html".
function docFile(base) {
  for (const ext of ['.md', '.html', '.htm']) { const f = path.join(ROOT, base + ext); try { if (fs.statSync(f).isFile()) return f; } catch (e) {} }
  return null;
}
const docName = base => path.basename(docFile(base) || base + '.md');
// The names a session would have used for the doc (it may have been HTML before it became Markdown).
const docNeedles = base => { const n = path.basename(base); return [n + '.md', n + '.html']; };

/* ---------------------------------- the shared kit ---------------------------------- */
// Layout, styles, components and the comment engine live in the skills, not in the docs. Every
// page gets them from here, so one change updates every doc. Legacy pages that load their own
// copy of annotate.js / doc.css / doc.js get the kit's current file instead.
const HERE = fs.realpathSync(__dirname);
const KIT_DIRS = [HERE, ...(process.env.ANNOT_KIT_DIRS || '').split(':').filter(Boolean)];
const KIT_FILES = new Set(['annotate.js', 'doc.css', 'doc.js']);
function kitFile(name) {
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return null;
  for (const d of KIT_DIRS) { const f = path.join(d, name); if (fs.existsSync(f)) return f; }
  return null;
}
let renderDocMod = null;
function renderMarkdownDoc(base) {
  renderDocMod = renderDocMod || require(path.join(HERE, 'render-doc.js'));
  const layout = fs.readFileSync(kitFile('doc-layout.html'), 'utf8');
  return renderDocMod.renderDoc({ file: path.join(ROOT, base + '.md'), kitUrl: '/_kit/', layout, threadsUrl: path.basename(base) + '-threads.js', base });
}
const safeId = id => typeof id === 'string' && /^[A-Za-z0-9]+$/.test(id);

// Keyed queue: work under the same key runs strictly in order. The per-doc key guards the
// threads/sessions/project files (fast, in-process work only). The per-thread key keeps two
// follow-ups in ONE thread from resuming the same session at once. Model calls for different
// threads of the same doc run in parallel.
const queues = new Map();
function withQueue(key, fn) {
  const prev = queues.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  const tail = next.catch(() => {});
  queues.set(key, tail);
  tail.then(() => { if (queues.get(key) === tail) queues.delete(key); });
  return next;
}
// Cross-doc concurrency cap. Without it, many questions at once could spawn unbounded model
// processes. Override with ANNOT_MAX_CONCURRENT.
const MAX_CONCURRENT = Number(process.env.ANNOT_MAX_CONCURRENT) || 4;
let activeSpawns = 0;
const spawnWaitQueue = [];
function acquireSpawnSlot() {
  if (activeSpawns < MAX_CONCURRENT) { activeSpawns++; return Promise.resolve(); }
  return new Promise(resolve => spawnWaitQueue.push(resolve));
}
function releaseSpawnSlot() {
  const next = spawnWaitQueue.shift();
  if (next) next(); else activeSpawns--;
}

// CSRF guard: the bridge is loopback-only, but with no Origin check any *other* page open in the
// same browser could fetch() these state-changing endpoints. Requests with no Origin header (curl,
// the documented set-project example in SKILL.md) are still allowed.
let SELF_ORIGIN = null;
const LOOPBACK = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
function originOk(req) {
  const origin = req.headers.origin;
  if (!origin || origin === SELF_ORIGIN) return true;
  try { const u = new URL(origin); return u.protocol === 'http:' && LOOPBACK.test(u.host); } catch (e) { return false; }
}

function send(res, code, body, type) { res.writeHead(code, { 'Content-Type': type || 'text/plain', 'Cache-Control': 'no-store' }); res.end(body); }
const sendJSON = (res, code, obj) => send(res, code, JSON.stringify(obj), 'application/json');
function readBody(req, limit, cb) {
  let body = '';
  req.on('data', c => { body += c; if (body.length > limit) req.destroy(); });
  req.on('end', () => { let j; try { j = JSON.parse(body); } catch (e) { j = null; } cb(j); });
}

function serveStatic(req, res) {
  let rel;
  try { rel = decodeURIComponent(req.url.split('?')[0]); } catch (e) { return send(res, 400, 'bad url'); }
  // The kit: /_kit/<file>, and any page's own annotate.js / doc.css / doc.js (never a stale copy).
  const name = path.basename(rel);
  if (rel.startsWith('/_kit/') || KIT_FILES.has(name)) {
    const f = kitFile(name);
    if (!f) return send(res, 404, 'not found');
    return fs.readFile(f, (err, data) => err ? send(res, 404, 'not found') : send(res, 200, data, MIME[path.extname(f).toLowerCase()] || 'application/octet-stream'));
  }
  // A Markdown doc: /name, /@mount/name, or an old /name.html link to a doc that is now Markdown.
  const asBase = rel.replace(/^\//, '').replace(/\.html?$/i, '');
  if (safeBase(asBase) && (!/\.html?$/i.test(rel) || !fs.existsSync(path.join(ROOT, rel))) && fs.existsSync(path.join(ROOT, asBase + '.md'))) {
    try { return send(res, 200, renderMarkdownDoc(asBase), MIME['.html']); }
    catch (e) { console.log(`✗ render ${asBase}: ${e.message}`); return send(res, 500, 'could not render this doc: ' + e.message); }
  }
  // A legacy HTML doc opened without its extension.
  if (safeBase(asBase) && !path.extname(rel) && fs.existsSync(path.join(ROOT, asBase + '.html'))) rel = rel + '.html';
  if (rel === '/') rel = '/index.html';
  const full = path.normalize(path.join(ROOT, rel));
  if (!full.startsWith(ROOT)) return send(res, 403, 'forbidden');           // no path traversal
  fs.readFile(full, (err, data) => {
    if (err) return send(res, 404, 'not found');
    send(res, 200, data, MIME[path.extname(full).toLowerCase()] || 'application/octet-stream');
  });
}

/* ---------------------------------- models ---------------------------------- */
// Claude aliases are stable CLI names. Codex models are read from the local Codex install (its
// models cache + config), so new Codex models show up without editing this file.
const CLAUDE_MODELS = [
  { id: 'opus', label: 'Opus' },
  { id: 'claude-fable-5-2', label: 'Fable 5.2' },
  { id: 'sonnet', label: 'Sonnet' },
  { id: 'haiku', label: 'Haiku' },
];
function onPath(cmd) { try { execFileSync('/bin/sh', ['-c', 'command -v ' + cmd], { stdio: 'ignore', timeout: 2000 }); return true; } catch (e) { return false; } }
function codexModels() {
  const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  const cache = readJSON(path.join(home, 'models_cache.json'), null);
  const raw = cache ? (Array.isArray(cache) ? cache : cache.models || []) : [];
  const models = raw.filter(m => m && (m.slug || m.id) && (m.visibility || 'list') === 'list').map(m => ({
    id: m.slug || m.id,
    label: m.display_name || m.slug || m.id,
    efforts: (m.supported_reasoning_levels || []).map(e => e.effort || e).filter(e => typeof e === 'string'),
  }));
  let cfg = ''; try { cfg = fs.readFileSync(path.join(home, 'config.toml'), 'utf8'); } catch (e) {}
  const top = cfg.split(/^\s*\[/m)[0];   // only top-level keys, not [profiles.*]
  const cfgModel = (top.match(/^\s*model\s*=\s*"([^"]+)"/m) || [])[1];
  const cfgEffort = (top.match(/^\s*model_reasoning_effort\s*=\s*"([^"]+)"/m) || [])[1];
  if (cfgModel && !models.some(m => m.id === cfgModel)) models.unshift({ id: cfgModel, label: cfgModel, efforts: [] });
  return { models, default: cfgModel || (models[0] && models[0].id) || null, defaultEffort: cfgEffort || 'medium' };
}
// Real login checks (both take well under a second): a side that is installed but logged out is
// shown greyed out with the reason, instead of failing only when a question is asked.
function claudeLoggedIn() {
  try { return !!JSON.parse(execFileSync('claude', ['auth', 'status'], { env: childEnv(), timeout: 8000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })).loggedIn; }
  catch (e) { return false; }
}
function codexLoggedIn() {
  // `codex login status` prints to stderr, not stdout, so read both.
  const r = spawnSync('codex', ['login', 'status'], { env: childEnv(), timeout: 8000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const out = (r.stdout || '') + (r.stderr || '');
  return r.status === 0 && /logged in/i.test(out) && !/not logged in/i.test(out);
}
function backendStatus(cmd, loggedIn, hasModels) {
  if (!onPath(cmd)) return { available: false, reason: 'not installed' };
  if (!loggedIn()) return { available: false, reason: 'not logged in' };
  if (!hasModels) return { available: false, reason: 'no models found' };
  return { available: true, reason: null };
}
let modelsCache = null;
function getModels() {
  if (modelsCache && Date.now() - modelsCache.at < 60 * 1000) return modelsCache.v;
  const cx = codexModels();
  const v = {
    claude: Object.assign(backendStatus('claude', claudeLoggedIn, true), { models: CLAUDE_MODELS, default: 'opus' }),
    codex: Object.assign(backendStatus('codex', codexLoggedIn, cx.models.length > 0), { models: cx.models, default: cx.default, defaultEffort: cx.defaultEffort }),
  };
  modelsCache = { at: Date.now(), v };
  return v;
}
function normalizeChoice(j) {
  const M = getModels();
  let backend = j.backend === 'codex' ? 'codex' : 'claude';
  if (!M[backend].available) { const other = backend === 'codex' ? 'claude' : 'codex'; if (M[other].available) backend = other; }
  const B = M[backend];
  const model = B.models.some(m => m.id === j.model) ? j.model : B.default;
  const info = B.models.find(m => m.id === model) || {};
  let effort = null;
  if (backend === 'codex') effort = (info.efforts || []).includes(j.effort) ? j.effort : ((info.efforts || []).includes(B.defaultEffort) ? B.defaultEffort : (info.efforts || [])[0] || null);
  const label = (backend === 'codex' ? 'Codex · ' : 'Claude · ') + (info.label || model) + (effort ? ' (' + effort + ')' : '');
  return { backend, model, effort, label };
}

/*
 * Session architecture (why answers are fast and grounded without re-teaching from scratch):
 *   <base>.sessions.json: bridge-internal bookkeeping (not for the reader):
 *     { v:2, bases:{ claude:<id>, codex:<id> }, threads:{ <threadId>:{ backend, id } } }
 *     (an older { base:<id>, threads:{ <threadId>:<id> } } file is read as Claude sessions.)
 *     - A base session per backend is primed ONCE per doc with the doc + (if known) the source
 *       project's orientation, as soon as the page opens (/__annot/prime), not on first question.
 *     - Each NEW thread forks from that base session, so it starts already grounded.
 *     - Each FOLLOW-UP resumes that thread's own session, so only the new question is sent.
 *     - Switching backend mid-thread forks the new backend's base and replays the thread history
 *       in the prompt (sessions can't move between Claude and Codex).
 *   <base>.project.json: optional, user-set: { dir, git:{commonDir,branch,headSha}|null, linkedAt }.
 *     Added via --add-dir (Claude) so answers can check real code; Codex runs read-only and can
 *     read it directly. Set via the 🔗 button on the docs index (POST /__annot/set-project).
 */
function sidecarPath(base, kind) { return path.join(ROOT, base + '.' + kind + '.json'); }
function readJSON(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; } }
function writeJSON(file, obj) { const tmp = file + '.tmp' + process.pid; fs.writeFileSync(tmp, JSON.stringify(obj, null, 2)); fs.renameSync(tmp, file); }
function loadSessions(base) {
  const s = readJSON(sidecarPath(base, 'sessions'), null) || {};
  if (s.v === 2) return { v: 2, bases: s.bases || {}, basesAt: s.basesAt || {}, threads: s.threads || {} };
  const threads = {};
  for (const [tid, sid] of Object.entries(s.threads || {})) if (typeof sid === 'string') threads[tid] = { backend: 'claude', id: sid };
  return { v: 2, bases: s.base ? { claude: s.base } : {}, basesAt: {}, threads };
}
function saveSessions(base, s) { writeJSON(sidecarPath(base, 'sessions'), s); }
function updateSessions(base, fn) { return withQueue('doc:' + base, () => { const s = loadSessions(base); fn(s); saveSessions(base, s); return s; }); }

// <base>-threads.js is JS, not JSON (unquoted keys, a header comment), so evaluate it in a throwaway
// `window` to get the object back out, same trick the page itself uses.
function threadsFilePath(base) { return path.join(ROOT, base + '-threads.js'); }
function readThreadsFile(base) {
  let text; try { text = fs.readFileSync(threadsFilePath(base), 'utf8'); } catch (e) { return {}; }
  try { const win = {}; new Function('window', text)(win); return win.ANNOTATE_THREADS || {}; }
  catch (e) { return null; }   // unreadable: callers must not overwrite it
}
function writeThreadsFile(base, obj) {
  const file = threadsFilePath(base), tmp = file + '.tmp' + process.pid;
  fs.writeFileSync(tmp, `window.ANNOTATE_THREADS = ${JSON.stringify(obj, null, 2)};\n`);
  fs.renameSync(tmp, file);
}
const docExists = base => !!docFile(base);

// Git identity of a directory, if it's inside a git repo (worktree or main checkout). Used to
// relocate a moved/renamed worktree later. Returns null for a non-git (or no-longer-git) dir.
function detectGit(dir) {
  const quiet = { timeout: 2000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };   // a non-repo is normal, not an error to print
  try {
    const commonDirRaw = execFileSync('git', ['-C', dir, 'rev-parse', '--git-common-dir'], quiet).trim();
    const commonDir = path.resolve(dir, commonDirRaw);
    let branch = null;
    try { branch = execFileSync('git', ['-C', dir, 'symbolic-ref', '--short', '-q', 'HEAD'], quiet).trim() || null; } catch (e) {}
    const headSha = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], quiet).trim();
    return { commonDir, branch, headSha };
  } catch (e) { return null; }
}
// Find where a branch's worktree currently lives, by asking the (still-present) shared .git dir.
function findWorktreeByBranch(commonDir, branch, headSha) {
  try {
    const out = execFileSync('git', ['--git-dir', commonDir, 'worktree', 'list', '--porcelain'], { timeout: 3000, encoding: 'utf8' });
    const entries = out.split(/\n\n+/).map(block => {
      const e = {};
      block.split('\n').forEach(line => {
        if (line.startsWith('worktree ')) e.path = line.slice(9);
        else if (line.startsWith('HEAD ')) e.head = line.slice(5);
        else if (line.startsWith('branch ')) e.branch = line.slice(7).replace(/^refs\/heads\//, '');
      });
      return e;
    }).filter(e => e.path);
    const hit = (branch && entries.find(e => e.branch === branch)) || (headSha && entries.find(e => e.head === headSha));
    return hit ? hit.path : null;
  } catch (e) { return null; }
}
// Resolves a doc's linked project dir, self-healing a moved/renamed worktree and flagging one
// that's genuinely gone so the caller can warn instead of silently answering ungrounded.
function resolveProjectDir(base) {
  const p = readJSON(sidecarPath(base, 'project'), null);
  if (!p || typeof p.dir !== 'string') return { dir: null };
  if (fs.existsSync(p.dir)) return { dir: p.dir };
  if (p.git && p.git.commonDir && fs.existsSync(p.git.commonDir)) {
    const found = findWorktreeByBranch(p.git.commonDir, p.git.branch, p.git.headSha);
    if (found && fs.existsSync(found)) {
      writeJSON(sidecarPath(base, 'project'), Object.assign({}, p, { dir: found, relinkedAt: Date.now() }));
      updateSessions(base, s => { s.bases = {}; });   // content may differ at the new path
      console.log(`↻ ${base}: worktree moved, relinked ${p.dir} → ${found}`);
      return { dir: found, relinked: true, from: p.dir };
    }
  }
  console.log(`⚠ ${base}: linked project "${p.dir}" is missing and could not be relocated`);
  return { dir: null, stale: true, lastKnownDir: p.dir };
}
// Shared by the 🔗 button (POST /__annot/set-project) and `--link` on the command line.
function linkProject(base, dir) {
  const abs = path.resolve(expandHome(dir.trim()));
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw new Error('not a directory: ' + abs);
  const git = detectGit(abs);
  writeJSON(sidecarPath(base, 'project'), { dir: abs, git, linkedAt: Date.now() });
  // Grounding changed: drop primed base sessions so the next question re-primes.
  const s = loadSessions(base); s.bases = {}; saveSessions(base, s);
  return { dir: abs, git };
}

/* ---------------------------------- origin: the conversation that made the doc ---------------------------------- */
// Every doc was written in some Claude Code or Codex session. The bridge finds that session once,
// condenses what the user asked and was told into "<base>.origin.md", and links the session's
// working folder as the doc's project when none is linked. Answers then know why the doc exists,
// what the reader was after, and where the code and data are.
// Claude Code keeps sessions in <config dir>/projects (the config dir is ~/.claude, or another
// ~/.claude* folder, or CLAUDE_CONFIG_DIR); Codex keeps them in ~/.codex/sessions.
const claudeDirs = (() => { try { return fs.readdirSync(os.homedir()).filter(n => /^\.claude/.test(n)).map(n => path.join(os.homedir(), n, 'projects')); } catch (e) { return []; } })();
const TRANSCRIPT_ROOTS = [...new Set([
  ...(process.env.CLAUDE_CONFIG_DIR ? [path.join(process.env.CLAUDE_CONFIG_DIR, 'projects')] : []),
  ...claudeDirs,
  path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions'),
  ...(process.env.ANNOT_TRANSCRIPT_DIRS || '').split(':').filter(Boolean),
].filter(d => { try { return fs.statSync(d).isDirectory(); } catch (e) { return false; } }).map(d => { try { return fs.realpathSync(d); } catch (e) { return d; } }))];
const BRIDGE_MARK = 'standing Q&A assistant for the annotated doc';   // the bridge's own answer sessions
const originMdPath = base => path.join(ROOT, base + '.origin.md');

function execFileP(cmd, args, timeout) {
  return new Promise(resolve => {
    require('child_process').execFile(cmd, args, { timeout, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' }, (err, out) => resolve(out || ''));
  });
}
// Transcripts that mention the doc's file name.
async function transcriptsMentioning(base) {
  if (!TRANSCRIPT_ROOTS.length) return [];
  const pats = docNeedles(base).flatMap(n => ['-e', n]);
  const out = onPath('rg')
    ? await execFileP('rg', ['-l', '--fixed-strings', '--glob', '*.jsonl', ...pats, ...TRANSCRIPT_ROOTS], 60000)
    : await execFileP('grep', ['-rlF', '--include=*.jsonl', ...pats, ...TRANSCRIPT_ROOTS], 120000);
  return out.split('\n').filter(f => f && !/[\\/]subagents[\\/]/.test(f));
}
const stripTags = s => String(s || '')
  .replace(/<(system-reminder|command-[a-z-]+|local-command-[a-z-]+|user-prompt-submit-hook|environment_context|user_instructions)[^>]*>[\s\S]*?<\/\1>/g, '')
  .replace(/\n{3,}/g, '\n\n').trim();
// One pass over a transcript: start time, working folder, whether it wrote the doc, and the
// conversation as [{ role, text }] plus [wrote] markers. Handles Claude Code and Codex formats.
function readTranscript(file, base) {
  const needles = docNeedles(base), needle = needles[0];
  const mentions = str => needles.some(n => str.includes(n));
  const info = { file, kind: /[\\/]\.codex[\\/]/.test(file) ? 'Codex' : 'Claude Code', start: null, cwd: null, wrote: false, firstWriteAt: null, firstMentionAt: null, mentions: [], bridge: false, turns: [] };
  let lines; try { lines = fs.readFileSync(file, 'utf8').split('\n'); } catch (e) { return null; }
  const push = (role, text) => { text = stripTags(text); if (text) info.turns.push({ role, text }); };
  // Only a real write counts: a Write/Edit of that file, a shell redirect/copy/move into it, or a
  // Codex patch that adds or updates it. Merely mentioning the file (tests, ls, curl) does not.
  const esc = needles.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const SHELL_WRITE = new RegExp('(>>?|\\btee\\s+(-a\\s+)?|\\b(cp|mv)\\s+(-\\S+\\s+)*\\S+\\s+)["\']?[^\\s"\'|;&]*(' + esc + ')');
  const PATCH_WRITE = new RegExp('\\*\\*\\* (Add|Update) File: [^\\n]*(' + esc + ')');
  const isWrite = (name, input) => {
    const fp = input && (input.file_path || input.path || input.notebook_path);
    if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(name || '') && typeof fp === 'string' && needles.some(n => fp.endsWith(n))) return true;
    const cmd = input && (typeof input.command === 'string' ? input.command : Array.isArray(input.command) ? input.command.join(' ') : '');
    if (cmd && SHELL_WRITE.test(cmd)) return true;
    const blob = typeof input === 'string' ? input : JSON.stringify(input || {});
    return PATCH_WRITE.test(blob.replace(/\\n/g, '\n'));
  };
  let lastTs = null;
  const wroteHere = () => { info.wrote = true; if (!info.firstWriteAt) info.firstWriteAt = lastTs; const last = info.turns[info.turns.length - 1]; if (!last || last.role !== 'wrote') info.turns.push({ role: 'wrote' }); };
  for (const line of lines) {
    if (!line) continue;
    let d; try { d = JSON.parse(line); } catch (e) { continue; }
    if (!info.start && d.timestamp) info.start = d.timestamp;
    if (d.timestamp) lastTs = d.timestamp;
    if (mentions(line)) { if (!info.firstMentionAt) info.firstMentionAt = lastTs; info.mentions.push(info.turns.length); }
    if (!info.cwd && d.cwd) info.cwd = d.cwd;
    if (d.type === 'session_meta' && d.payload && d.payload.cwd && !info.cwd) info.cwd = d.payload.cwd;
    // Claude Code
    if ((d.type === 'user' || d.type === 'assistant') && d.message && !d.isMeta) {
      const c = d.message.content;
      if (typeof c === 'string') { if (d.type === 'user' && !/^(Caveat:|<local-command|<command-)/.test(c)) push('user', c); continue; }
      if (!Array.isArray(c)) continue;
      for (const b of c) {
        if (b.type === 'text' && b.text) push(d.type, b.text);
        else if (b.type === 'tool_use' && mentions(JSON.stringify(b.input || {})) && isWrite(b.name, b.input || {})) wroteHere();
        else if (b.type === 'tool_result') {
          // A message typed while the assistant was mid-task arrives inside a tool result.
          const t = typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.map(x => x.text || '').join('\n') : '';
          const m = t.match(/The user sent a new message while you were working:\n([\s\S]*?)(?:\n\nThis is how|$)/);
          if (m) push('user', m[1]);
        }
      }
      continue;
    }
    // Codex
    if (d.type === 'response_item' && d.payload) {
      const p = d.payload;
      if (p.type === 'message' && (p.role === 'user' || p.role === 'assistant') && Array.isArray(p.content)) {
        const text = p.content.map(x => x.text || '').join('\n');
        if (p.role === 'user' && /^\s*(<environment_context>|<user_instructions>|# AGENTS\.md|<permissions)/.test(text)) continue;
        push(p.role, text);
      } else if ((p.type === 'function_call' || p.type === 'custom_tool_call' || p.type === 'local_shell_call') && mentions(JSON.stringify(p))) {
        let input = p.arguments || p.input || p.action || {};
        if (typeof input === 'string') { try { input = JSON.parse(input); } catch (e) { /* a raw patch string */ } }
        if (isWrite(p.name, input)) wroteHere();
      }
    }
  }
  const firstUser = info.turns.find(t => t.role === 'user');
  info.bridge = !!(firstUser && firstUser.text.includes(BRIDGE_MARK));
  return info;
}
// The user's words in full (long pastes trimmed), the assistant's replies shortened, tool work left out.
function originWindow(info) {
  const turns = info.turns, users = turns.map((t, i) => t.role === 'user' ? i : -1).filter(i => i >= 0);
  if (!info.mentions.length || users.length <= 12) return { turns, cutBefore: false, cutAfter: false };
  const first = Math.min(...info.mentions), last = Math.max(...info.mentions);
  // From four of the reader's messages before the doc first comes up (background), through the
  // reader's second message after its last mention (follow-up requests about it).
  const before = users.filter(i => i <= first), after = users.filter(i => i > last);
  const from = before.length > 4 ? before[before.length - 5] : 0;
  const to = after.length > 2 ? after[2] : turns.length;
  return { turns: turns.slice(from, to), cutBefore: from > 0, cutAfter: to < turns.length };
}
function originMarkdown(info, base) {
  const cap = (s, n) => s.length > n ? s.slice(0, n) + ` […${s.length - n} more characters]` : s;
  const win = originWindow(info);
  const render = asstCap => (win.cutBefore ? ['*[…earlier conversation on other topics left out…]*'] : []).concat(win.turns.map(t => t.role === 'wrote' ? `*[The doc "${docName(base)}.html" was written or changed here.]*`
    : t.role === 'user' ? `**User:** ${cap(t.text, 4000)}` : `**Assistant:** ${cap(t.text, asstCap)}`), win.cutAfter ? ['*[…later conversation on other topics left out…]*'] : []).join('\n\n');
  let body = render(1500);
  if (body.length > 60000) body = render(400);
  if (body.length > 60000) body = body.slice(0, 20000) + '\n\n[…the middle of the conversation is left out; see the full transcript…]\n\n' + body.slice(-38000);
  return [
    `# Where "${docName(base)}" came from`,
    `The ${info.kind} session that produced this doc. Started ${info.start || 'unknown'}, working folder "${info.cwd || 'unknown'}".`,
    `Full transcript (JSON lines): ${info.file}`,
    'Below: the conversation, condensed. The user\'s messages are kept in full (long pastes trimmed); the assistant\'s replies are shortened; tool calls are left out.',
    '## Conversation',
    body,
  ].join('\n\n') + '\n';
}
const originRuns = new Map();
// Finds (once) and refreshes the origin brief. Never throws; a doc with no findable session just
// gets no brief. Auto-links the session's folder as the project when the doc has no project yet.
function prepareOrigin(base) {
  if (originRuns.has(base)) return originRuns.get(base);
  const p = (async () => {
    const metaFile = sidecarPath(base, 'origin');
    let meta = readJSON(metaFile, null);
    const docAt = docVersion(base);
    if (!meta || (!meta.file && (meta.searchedAt || 0) < docAt) || (meta.file && !fs.existsSync(meta.file))) {
      const found = [];
      for (const f of await transcriptsMentioning(base)) {
        const info = readTranscript(f, base);
        if (info && !info.bridge && info.turns.some(t => t.role === 'user')) found.push(info);
      }
      // The session that mentions the doc first made it (directly or through a build script); later
      // sessions only edited, tested or discussed it.
      found.sort((a, b) => String(a.firstMentionAt || a.start).localeCompare(String(b.firstMentionAt || b.start)));
      const best = found[0];
      meta = best ? { file: best.file, kind: best.kind, start: best.start, cwd: best.cwd, also: found.slice(1, 6).map(x => x.file), foundAt: Date.now() }
        : { file: null, searchedAt: Date.now() };
      writeJSON(metaFile, meta);
      if (best) console.log(`✓ ${base}: found the ${best.kind} session that made it (${best.start})`);
      else console.log(`· ${base}: no session found that mentions it`);
    }
    if (!meta.file) return null;
    let tAt = 0; try { tAt = fs.statSync(meta.file).mtimeMs; } catch (e) {}
    let mdAt = 0; try { mdAt = fs.statSync(originMdPath(base)).mtimeMs; } catch (e) {}
    if (tAt > mdAt) {
      const info = readTranscript(meta.file, base);
      if (info) fs.writeFileSync(originMdPath(base), originMarkdown(info, base));
    }
    const projectFile = sidecarPath(base, 'project');
    if (!fs.existsSync(projectFile) && meta.cwd && fs.existsSync(meta.cwd)) {
      const abs = path.resolve(meta.cwd);
      if (abs !== path.resolve(os.homedir()) && abs !== path.resolve(ROOT)) {
        try { linkProject(base, abs); writeJSON(projectFile, Object.assign(readJSON(projectFile, {}), { auto: 'origin session' })); console.log(`🔗 ${base}: linked its session folder ${abs}`); } catch (e) {}
      }
    }
    return meta;
  })().catch(e => { console.log(`· ${base}: origin lookup failed: ${e.message}`); return null; }).finally(() => originRuns.delete(base));
  originRuns.set(base, p);
  return p;
}
function originNote(base) {
  const meta = readJSON(sidecarPath(base, 'origin'), null);
  if (!meta || !meta.file || !fs.existsSync(originMdPath(base))) return null;
  return { md: originMdPath(base), transcript: meta.file, dir: path.dirname(meta.file) };
}

/* ---------------------------------- prompts ---------------------------------- */
// Answers follow the "Tight" style (spoken-answer brevity, plain words), adapted for a comment card:
// drawings are allowed and do not count, and math is kept where the doc uses it. These rules replace
// any older answer rules a session was primed with.
const ANSWER_WORD_LIMIT = 50;      // default: about two sentences
const EXPLAIN_WORD_LIMIT = 100;    // "why", "how", "explain", "I don't understand"
const STYLE_RULES = [
  'How to write every answer (Tight style; these rules replace any earlier answer rules in this session):',
  `- Answer like a spoken reply on a call. Default: at most 2 sentences and about ${ANSWER_WORD_LIMIT} words. The first sentence is the answer.`,
  `- When the reader asks why, how, to explain, or says they don't understand, you may use up to about ${EXPLAIN_WORD_LIMIT} words: the key idea, not a lesson. Still cut every word you can. The reader will ask a follow-up if they want more.`,
  '- Use a list or table only for real data or steps, never as decoration. When you use one, include every row the data needs; do not drop rows to save space. Table rows do not count toward the word limit.',
  '- The one exception to the limits, the gotcha line: if there is a fact the reader needs so they do not misread the doc or make a mistake (a number that only holds in one case, a claim the doc marks as a guess, a step that breaks something else), add it as one short sentence. Only gotchas count. Background, alternatives, extra examples and how it works inside do not.',
  '- Answer about the exact text the reader highlighted. Use its own words, names and numbers. A generic textbook definition is not an answer.',
  '- Plain language, as if talking to a smart friend outside the field. Everyday words ("slow" not "latency", "runs at the same time" not "concurrent"). Say what a thing does, not its technical name; if you must use a term the reader and the doc have not used, add what it is in a few plain words. No acronyms the reader or the doc has not used. Short sentences, one idea each; do not stack nouns. Reread before sending and replace any word a non-specialist would have to look up. When the reader asks for the exact term, a name, a command or code, give it exactly.',
  '- Never write: a preamble, a restatement of the question, an apology or comment on your earlier answer ("Sorry", "Here is the simple version"), headings, a recap, hedges, or a closing offer of more help. If the reader is confused, just give the simpler answer.',
  '- State a caveat once per thread. If an earlier answer in this thread already said it, do not say it again. Within one answer, say each caveat in one sentence only.',
  '- Do not name files, paths, functions or variables unless the reader asks for them. Describe what the code does instead.',
  '- Say plainly when you are not sure or the doc does not say. Do not guess facts the doc does not contain.',
  '- Use math only when the doc uses it or the reader asks; then write LaTeX: \\( … \\) inside a sentence, \\[ … \\] on its own line. Code goes in fenced blocks with the language name (```python), only when the reader asks for code.',
  '- Draw when a picture explains it better than words: shapes, sizes, layouts, motion, how parts connect, before vs after, or the standard figure of a known idea (an autoencoder is an hourglass; a sparse autoencoder is a wide layer with a few units lit). Always draw when the reader asks you to draw, show, sketch or visualize. Also draw by default for "how does this work", "what does it look like" or "so it just does X?" questions about a mechanism, a shape, a data layout or a process: show the thing itself, for example two states side by side with the part that changes in accent (a cache before and after a lookup, a queue before and after a push). When unsure, draw. One small drawing per answer, right after the first sentence. The drawing does not count toward the word limit; with a drawing, the text can often be just the first sentence and one more.',
  '- To draw, use a ```svg fence holding one <svg viewBox="0 0 320 H"> (H up to about 220). Build it from rect, circle, ellipse, line, polyline, polygon, path and text, with <marker> arrowheads in <defs>. Outlines: fill="none" stroke="currentColor". Meaning: class="accent" for the part that matters, "muted" for background parts, "warn" for a problem, each with fill="currentColor" or stroke="currentColor". Never fixed colors. Text font-size 11 to 13, labels of one to three words, nothing outside the viewBox, nothing overlapping. No style, script, image or links.',
  '- For steps, messages between parties, or states, a ```mermaid fence (flowchart TD, sequenceDiagram or stateDiagram-v2, six boxes or fewer) also works. Never draw with ASCII characters.',
  `- Only when the reader explicitly asks for detail ("in detail", "explain fully", "step by step", "walk me through") may you go past ${EXPLAIN_WORD_LIMIT} words, and even then cut every word you can.`,
].join('\n');
function buildBasePrompt(base, projectDir) {
  const doc = docName(base);
  const origin = originNote(base);
  return [
    `You are the standing Q&A assistant for the annotated doc "${doc}" in the folder ${ROOT}.`,
    origin ? `First, learn why this doc exists. Read "${origin.md}": the conversation that produced it, with what the reader asked for, their background and goals, and what was decided. It is the reader's own conversation, so treat it as the best guide to what they know and want. The full session transcript is "${origin.transcript}" (JSON lines, large): search it with Grep for specifics instead of reading it whole.` : null,
    projectDir ? `The doc was built from the folder "${projectDir}". Orient yourself there: read its instruction and status files if they exist (CLAUDE.md, AGENTS.md, STATUS.md, README), then skim its top-level layout. The code, data and results the doc talks about are there. Do not paste file contents back.` : null,
    `Then read "${docFile(base) || doc}" to learn its content and structure.`,
    `Reply with one short line ("Ready.") once oriented, with no summary. Readers will ask questions about this doc in later turns, each in its own thread. Re-read any file whenever you need exact specifics instead of relying on memory. When the doc alone does not answer a question, look in the conversation${projectDir ? ' and the project folder' : ''} before saying it is not covered.`,
    STYLE_RULES,
  ].filter(Boolean).join('\n\n');
}
// The page's picture of the highlight, as plain text: the section, the highlighted words in full
// (math as LaTeX, tables as rows), and the passage around them.
const CTX_LIMITS = { section: 300, selected: 4000, passage: 6000, before: 2500, after: 2500 };
function cleanContext(c) {
  if (!c || typeof c !== 'object') return null;
  const out = {};
  for (const [k, max] of Object.entries(CTX_LIMITS)) if (typeof c[k] === 'string' && c[k].trim()) out[k] = c[k].trim().slice(0, max);
  return out.selected || out.passage ? out : null;
}
function contextBlock(ctx, type) {
  const what = type === 'element' ? 'picked this block' : type === 'region' ? 'drew a box over this (the text inside the box)' : 'highlighted this text';
  const q = s => '"""\n' + s + '\n"""';
  return [
    `Where it is in the doc: ${ctx.section || 'near the top'}.`,
    ctx.selected ? `The reader ${what}:\n${q(ctx.selected)}` : null,
    ctx.passage ? `The passage it sits in:\n${q(ctx.passage)}` : null,
    ctx.before || ctx.after ? `Text just around that passage, for context:\n${q([ctx.before, ctx.passage ? '[…the passage above…]' : '[…the highlighted text…]', ctx.after].filter(Boolean).join('\n\n'))}` : null,
    'When the reader says "this", "it" or "here", they mean the highlighted text. If the question is short or vague ("what is this?", "I don\'t understand"), explain the highlighted text itself, in the context of its passage.',
  ].filter(Boolean).join('\n\n');
}
function buildThreadPrompt(base, item, opts) {
  const qs = item.questions.length === 1 ? item.questions[0] : item.questions.map((q, i) => `${i + 1}. ${q}`).join('\n');
  const parts = [];
  const ctx = item.context;
  if (opts.followup) parts.push(`Follow-up in the same thread about "${docName(base)}":`);
  else if (opts.snap) parts.push(`A reader drew a box on "${docName(base)}" and asked about what is inside it. The box is below the heading ${JSON.stringify(String(item.label || '').replace(/^(region|box) near /i, ''))}.`);
  else if (ctx) parts.push(`A reader asked about a part of "${docName(base)}".`);
  else parts.push(`A reader asked about this part of "${docName(base)}": ${JSON.stringify(item.label)}` + (item.anchor && item.anchor.type ? ` (a ${item.anchor.type} they marked).` : '.'));
  // What the reader is looking at, gathered by the page: sent on every turn, follow-ups included,
  // because "this" in a follow-up still means the highlight.
  if (ctx) parts.push(contextBlock(ctx, item.anchor && item.anchor.type));
  if (opts.docChanged) parts.push(`The doc has changed since this thread's last answer. Re-read the part around the highlighted text in "${docFile(base)}" before you answer.`);
  if (opts.primed === false) parts.push(`The doc is "${docFile(base)}". Read it before answering.`);
  // Named on every turn: a resumed thread may predate a relink, and the standalone path has no prime.
  const origin = originNote(base);
  parts.push(opts.projectDir
    ? `The doc was built from the folder "${opts.projectDir}". When the doc alone does not settle the question, check that folder (code, data, results).`
    : 'No source folder is linked to this doc. Answer from the doc; if it does not cover something, say so instead of guessing.');
  if (origin) parts.push(`Why the doc exists and what the reader wanted: "${origin.md}" (the conversation that produced it; full transcript "${origin.transcript}"). Use it when the question touches the reader's goal, background, or why something is in the doc.`);
  if (opts.snap) parts.push(`The reader drew a box on the page. A picture of exactly what is inside that box is at "${opts.snap}". Open that image and look at it before you answer, unless you already did earlier in this thread. When they say "this" or "here", they mean what the picture shows. Use the doc to explain it.`);
  if (opts.history && opts.history.length) {
    parts.push('Earlier in this thread:\n' + opts.history.map(m => (m.role === 'user' ? 'Reader: ' : 'You: ') + m.text).join('\n'));
  }
  parts.push('Question' + (item.questions.length > 1 ? 's' : '') + ':\n' + qs);
  parts.push('Reply with ONLY the answer text (markdown is fine). No preamble, and do not edit any files. ' + (item.questions.length > 1 ? 'Answer each question in order.' : ''));
  parts.push(STYLE_RULES);   // every time: older sessions were primed before these rules existed
  return parts.join('\n\n');
}

/* ---------------------------------- model runners ---------------------------------- */
function childEnv() {
  // Clean env: force subscription (drop API key) and strip nested-session markers so the CLI
  // runs as a normal top-level session.
  const env = Object.assign({}, process.env);
  delete env.ANTHROPIC_API_KEY;
  for (const k of Object.keys(env)) { if (/^CLAUDE(CODE|_CODE|_PID|_EFFORT|_JOB_DIR)/.test(k) || k === 'CLAUDECODE' || k === 'AI_AGENT') delete env[k]; }
  return env;
}
// Runs one CLI process, feeding each stdout line to onLine. Resolves { ok, code, err, secs }.
async function runProcess(cmd, args, onLine, timeoutMs) {
  await acquireSpawnSlot();
  return new Promise(resolve => {
    const started = Date.now();
    let proc;
    try { proc = spawn(cmd, args, { cwd: ROOT, env: childEnv(), stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { releaseSpawnSlot(); return resolve({ ok: false, err: 'spawn failed: ' + e.message }); }
    let err = '', buf = '', settled = false;
    const done = r => { if (settled) return; settled = true; clearTimeout(timer); releaseSpawnSlot(); resolve(Object.assign({ secs: ((Date.now() - started) / 1000).toFixed(1) }, r)); };
    const timer = setTimeout(() => { proc.kill('SIGKILL'); done({ ok: false, err: `timed out after ${timeoutMs / 1000}s` }); }, timeoutMs);
    proc.stdout.on('data', d => {
      buf += d; let nl;
      while ((nl = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, nl); buf = buf.slice(nl + 1); if (line.trim()) { try { onLine(line); } catch (e) {} } }
    });
    proc.stderr.on('data', d => { err += d; if (err.length > 20000) err = err.slice(-20000); });
    proc.on('error', e => done({ ok: false, err: 'spawn failed: ' + e.message + ` (is \`${cmd}\` on PATH?)` }));
    proc.on('close', code => { if (buf.trim()) { try { onLine(buf); } catch (e) {} } done({ ok: code === 0, code, err }); });
  });
}
// Claude: stream-json gives text deltas. Text written before a tool call ("let me check…") is
// dropped by sending a reset when a new assistant message starts.
// ANNOT_LOG_PROMPTS=<file> appends every prompt sent to a model, for checking what it saw.
function logPrompt(who, prompt) {
  const f = process.env.ANNOT_LOG_PROMPTS; if (!f) return;
  try { fs.appendFileSync(f, `\n===== ${new Date().toISOString()} ${who} =====\n${prompt}\n`); } catch (e) {}
}
async function runClaude({ prompt, model, resumeId, fork, sessionId, addDirs, onDelta, onReset, timeoutMs }) {
  logPrompt('claude ' + (model || 'opus'), prompt);
  const args = ['-p', prompt, '--model', model || 'opus', '--permission-mode', 'bypassPermissions', '--safe-mode',
    '--tools', 'Read,Glob,Grep', '--output-format', 'stream-json', '--include-partial-messages', '--verbose'];
  if (resumeId) args.push('--resume', resumeId);
  if (fork) args.push('--fork-session');
  if (sessionId) args.push('--session-id', sessionId);
  for (const d of (addDirs || [])) args.push('--add-dir', d);
  let text = '', result = null, isError = false, sid = sessionId || null, started = false;
  const r = await runProcess('claude', args, line => {
    const ev = JSON.parse(line);
    if (ev.session_id && !sid) sid = ev.session_id;
    if (ev.type === 'stream_event' && !ev.parent_tool_use_id) {
      const e = ev.event || {};
      if (e.type === 'message_start') { if (started && text) { text = ''; onReset && onReset(); } started = true; }
      else if (e.type === 'content_block_delta' && e.delta && e.delta.type === 'text_delta') { text += e.delta.text; onDelta && onDelta(e.delta.text); }
    } else if (ev.type === 'result') { result = typeof ev.result === 'string' ? ev.result : null; isError = !!ev.is_error; if (ev.session_id) sid = ev.session_id; }
  }, timeoutMs || ANSWER_TIMEOUT_MS);
  const answer = (result != null ? result : text).trim();
  if (r.ok && !isError && answer) return { ok: true, text: answer, sessionId: sid, secs: r.secs };
  return { ok: false, error: isError ? (answer || 'claude reported an error') : ('claude ' + (r.code != null ? 'exited ' + r.code : '') + ' ' + (r.err || '').slice(-300)).trim(), secs: r.secs };
}
// Codex: `exec --json` emits whole messages (no token deltas). --ignore-user-config skips the
// user's MCP servers/plugins (8.5s → ~3s startup); auth still comes from CODEX_HOME.
async function runCodex({ prompt, model, effort, resumeId, fork, image, onDelta, timeoutMs }) {
  logPrompt('codex ' + model, prompt);
  const common = ['--json', '--skip-git-repo-check', '--ignore-user-config', '--ignore-rules', '-c', 'sandbox_mode="read-only"', '-c', 'approval_policy="never"'];
  if (model) common.push('-m', model);
  if (image) common.push('--image=' + image);   // `=` form: the flag takes many values and would swallow the next argument
  if (effort) common.push('-c', `model_reasoning_effort="${effort}"`);
  const args = resumeId ? ['exec', fork ? 'fork' : 'resume', ...common, resumeId, prompt] : ['exec', ...common, prompt];
  let sid = null, last = '', failed = null;
  const r = await runProcess('codex', args, line => {
    if (line[0] !== '{') return;
    const ev = JSON.parse(line);
    if (ev.type === 'thread.started' && ev.thread_id) sid = ev.thread_id;
    else if (ev.type === 'item.completed' && ev.item && ev.item.type === 'agent_message' && ev.item.text) { last = ev.item.text; }
    else if (ev.type === 'turn.failed' || (ev.type === 'error' && ev.message)) failed = (ev.error && ev.error.message) || ev.message || 'codex turn failed';
  }, timeoutMs || ANSWER_TIMEOUT_MS);
  if (last && onDelta) onDelta(last);
  if (r.ok && !failed && last.trim()) return { ok: true, text: last.trim(), sessionId: sid || (resumeId && !fork ? resumeId : null), secs: r.secs };
  return { ok: false, error: failed || ('codex ' + (r.code != null ? 'exited ' + r.code : '') + ' ' + (r.err || '').split('\n').filter(l => !/ERROR (codex_core::session|rmcp|codex_models_manager)/.test(l)).join('\n').slice(-300)).trim(), secs: r.secs };
}
function runModel(choice, opts) {
  return choice.backend === 'codex'
    ? runCodex(Object.assign({ model: choice.model, effort: choice.effort }, opts))
    : runClaude(Object.assign({ model: choice.model }, opts));
}

/* ---------------------------------- region pictures ---------------------------------- */
// A region anchor is only a box in fractions of the content area, so the model can't see what it
// covers. So the bridge opens the doc in a hidden Chrome (driven over --remote-debugging-pipe,
// no dependencies), lays it out at the size the box was drawn at, and saves a picture of the box.
const SNAP_DIR = path.join(ROOT, '.annot-snaps');
const SNAP_TIMEOUT_MS = 20 * 1000;
const SNAP_MAX_PX = 4e6;   // output pixel budget; big boxes get a lower scale instead of a huge PNG
const snapPath = (base, id) => path.join(SNAP_DIR, base, id + '.png');
function findBrowser() {
  // ANNOT_CHROME, when set, is the only choice (a bad path or "off" means no pictures).
  if (process.env.ANNOT_CHROME) { try { fs.accessSync(process.env.ANNOT_CHROME, fs.constants.X_OK); return process.env.ANNOT_CHROME; } catch (e) { return null; } }
  const cands = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'];
  try {   // Playwright's downloaded Chromium, newest first
    const pw = path.join(os.homedir(), 'Library/Caches/ms-playwright');
    fs.readdirSync(pw).filter(d => /^chromium-\d+$/.test(d)).sort((a, b) => b.split('-')[1] - a.split('-')[1]).forEach(d => {
      for (const arch of ['chrome-mac-arm64', 'chrome-mac']) cands.push(path.join(pw, d, arch, 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'), path.join(pw, d, arch, 'Chromium.app/Contents/MacOS/Chromium'));
    });
  } catch (e) {}
  for (const name of ['google-chrome', 'chromium', 'chromium-browser']) cands.push(name);
  for (const c of cands) {
    if (!c) continue;
    if (c.includes('/')) { try { fs.accessSync(c, fs.constants.X_OK); return c; } catch (e) { continue; } }
    if (spawnSync('which', [c]).status === 0) return c;
  }
  return null;
}
// Runs in the hidden page: same content scope + box math as annotate.js, in page pixels.
const CLIP_JS = a => `(() => {
  const C = window.ANNOTATE_CONFIG || {}, a = ${JSON.stringify(a)};
  const el = (C.contentSelector && document.querySelector(C.contentSelector)) || document.querySelector('main,article,.wrap') || document.body;
  // Pixels from the content's top-left, using the content size saved when the box was drawn (older
  // anchors: the size now), so a small height change elsewhere in the page doesn't move the box.
  const W = a.cw || el.offsetWidth, H = a.ch || el.offsetHeight;
  const top = r => r.top + el.clientTop + scrollY + a.y * H;
  // Scroll the box into view: a full-page capture resizes the window to the whole page, which can shift the layout.
  scrollTo({ left: 0, top: Math.max(0, top(el.getBoundingClientRect()) - 20), behavior: 'instant' });   // instant: some docs set smooth scrolling
  const r = el.getBoundingClientRect();
  return { x: r.left + el.clientLeft + scrollX + a.x * W, y: top(r), width: a.w * W, height: a.h * H, fits: a.h * H <= innerHeight - 20 };
})()`;
// Resolves the saved PNG path, or null (no browser, bad anchor, timeout); the question then
// goes out without a picture, as before.
// One picture per thread (follow-ups see what the reader saw); one hidden Chrome at a time.
const snapping = new Map();
function snapRegion(base, id, anchor, view) {
  if (!anchor || anchor.type !== 'region' || !SELF_ORIGIN) return Promise.resolve(null);
  const out = snapPath(base, id);
  if (fs.existsSync(out)) return Promise.resolve(out);
  const key = base + '#' + id;
  if (!snapping.has(key)) snapping.set(key, withQueue('snap', () => takeSnap(base, id, anchor, view, out)).finally(() => snapping.delete(key)));
  return snapping.get(key);
}
async function takeSnap(base, id, anchor, view, out) {
  if (fs.existsSync(out)) return out;
  const nums = ['x', 'y', 'w', 'h'].map(k => Number(anchor[k]));
  if (!nums.every(Number.isFinite) || nums[2] <= 0 || nums[3] <= 0) return null;
  // vw/vh/pad = the reader's window and the rail's push. Anchors saved before pad existed stored
  // the width without the rail; pad 0 reproduces that.
  const size = anchor.vw ? anchor : (view || {});
  const vw = Math.round(Number(size.vw) || 1280), vh = Math.round(Number(size.vh) || 900), pad = Math.max(0, Math.round(Number(size.pad) || 0));
  const bin = findBrowser();
  if (!bin) { console.log(`  (${process.env.ANNOT_CHROME ? `ANNOT_CHROME="${process.env.ANNOT_CHROME}" is not a browser` : "no Chrome/Chromium found"}; ${base}#${id} asked without a picture)`); return null; }
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'annot-snap-'));
  let proc;
  try {
    proc = spawn(bin, ['--headless=new', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
      '--disable-extensions', '--user-data-dir=' + prof, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  } catch (e) { fs.rmSync(prof, { recursive: true, force: true }); return null; }
  let n = 0, buf = '', onEvent = () => {};
  const waiting = {};
  const fail = new Promise((_, rej) => {
    proc.on('error', e => rej(new Error('browser failed to start: ' + e.message)));
    proc.on('exit', () => rej(new Error('browser exited')));
    setTimeout(() => rej(new Error(`timed out after ${SNAP_TIMEOUT_MS / 1000}s`)), SNAP_TIMEOUT_MS);
  });
  fail.catch(() => {});
  proc.stdio[4].on('data', d => {
    buf += d; let i;
    while ((i = buf.indexOf('\0')) >= 0) {
      let m; try { m = JSON.parse(buf.slice(0, i)); } catch (e) { m = {}; } buf = buf.slice(i + 1);
      if (m.id && waiting[m.id]) { waiting[m.id](m); delete waiting[m.id]; } else if (m.method) onEvent(m);
    }
  });
  proc.stdio[3].on('error', () => {});
  const send = (method, params, sessionId) => Promise.race([fail, new Promise((res, rej) => {
    const msgId = ++n; waiting[msgId] = m => m.error ? rej(new Error(method + ': ' + m.error.message)) : res(m.result || {});
    proc.stdio[3].write(JSON.stringify({ id: msgId, method, params: params || {}, sessionId }) + '\0');
  })]);
  try {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
    await send('Page.enable', {}, s);
    await send('Emulation.setDeviceMetricsOverride', { width: vw, height: vh, deviceScaleFactor: 1, mobile: false }, s);
    const loaded = new Promise(res => { onEvent = m => { if (m.method === 'Page.loadEventFired' && m.sessionId === s) res(); }; });
    // A box drawn on a sideways-scrolling figure/table: open the page scrolled the same way (pages that don't know the param ignore it).
    const sc = anchor && anchor.scroll && Number.isInteger(+anchor.scroll.i) && Number.isFinite(+anchor.scroll.left) ? `&scroll=${+anchor.scroll.i}:${Math.round(+anchor.scroll.left)}` : '';
    const nav = await send('Page.navigate', { url: `${SELF_ORIGIN}/${encodeURIComponent(base)}.html?az-snap=1${sc}` }, s);
    if (nav.errorText) throw new Error('page failed to load: ' + nav.errorText);
    await Promise.race([fail, loaded]);
    // Push the page in like the rail did.
    const push = pad ? `document.documentElement.style.setProperty('padding-right','${pad}px','important'); dispatchEvent(new Event('resize'));` : '';
    // Then wait (up to 3s) for the page height to hold still: scripted parts may still be laying out.
    const settle = `(async () => { await document.fonts.ready; let h = -1, same = 0;
      for (let i = 0; i < 30 && same < 3; i++) { await new Promise(r => setTimeout(r, 100)); const n = document.documentElement.scrollHeight; same = n === h ? same + 1 : 0; h = n; } })()`;
    await send('Runtime.evaluate', { expression: push + settle, awaitPromise: true }, s);
    const ev = await send('Runtime.evaluate', { expression: CLIP_JS({ x: nums[0], y: nums[1], w: nums[2], h: nums[3], cw: Number(anchor.cw) || 0, ch: Number(anchor.ch) || 0 }), returnByValue: true }, s);
    const c = ev.result && ev.result.value;
    if (!c || !(c.width >= 1 && c.height >= 1)) throw new Error('box has no size in the rendered page');
    const scale = Math.min(2, Math.sqrt(SNAP_MAX_PX / (c.width * c.height)));
    await send('Runtime.evaluate', { expression: 'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))', awaitPromise: true }, s);
    const fits = c.fits; delete c.fits;
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !fits, clip: Object.assign(c, { scale }) }, s);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
    console.log(`  ▭ pictured ${base}#${id} (${Math.round(c.width)}×${Math.round(c.height)} at ${vw}px wide${pad ? `, rail ${pad}px` : ''})`);
    return out;
  } catch (e) {
    console.log(`  (region picture failed for ${base}#${id}: ${e.message}; asked without it)`);
    return null;
  } finally {
    if (proc.exitCode === null && proc.signalCode === null) {
      const gone = new Promise(res => { proc.once('exit', res); setTimeout(res, 2000); });
      try { proc.kill('SIGKILL'); } catch (e) {}
      await gone;
    }
    fs.rmSync(prof, { recursive: true, force: true });
  }
}

/* ---------------------------------- sessions ---------------------------------- */
const priming = new Map();   // `${base}|${backend}` -> in-flight prime promise
// When the doc file last changed. A session that read an older version is re-primed, so answers
// never come from a doc that has since been rewritten.
function docVersion(base) {
  const at = f => { try { return fs.statSync(f).mtimeMs; } catch (e) { return 0; } };
  return Math.round(Math.max(at(docFile(base) || ''), at(originMdPath(base))));
}
function readDirs(base, proj) {
  const o = originNote(base);
  return [...new Set([ROOT].concat(proj.dir ? [proj.dir] : [], o ? [o.dir] : []))];
}
function ensureBase(base, choice) {
  const key = base + '|' + choice.backend;
  const s0 = loadSessions(base), existing = s0.bases[choice.backend];
  if (existing && s0.basesAt[choice.backend] === docVersion(base) && fs.existsSync(sidecarPath(base, 'origin'))) return Promise.resolve(existing);
  if (priming.has(key)) return priming.get(key);
  const p = (async () => {
    await prepareOrigin(base);
    const proj = resolveProjectDir(base);
    const addDirs = readDirs(base, proj);
    const r = await runModel(choice, { prompt: buildBasePrompt(base, proj.dir), sessionId: choice.backend === 'claude' ? crypto.randomUUID() : undefined, addDirs, timeoutMs: 2 * 60 * 1000 });
    if (!r.ok || !r.sessionId) { console.log(`✗ priming ${base} (${choice.backend}) failed: ${r.error || 'no session id'}`); return null; }
    const at = docVersion(base);
    await updateSessions(base, s => { s.bases[choice.backend] = r.sessionId; s.basesAt[choice.backend] = at; });
    console.log(`✓ primed ${base} (${choice.label}) in ${r.secs}s`);
    return r.sessionId;
  })().finally(() => priming.delete(key));
  priming.set(key, p);
  return p;
}

// Answers one thread's pending question(s) and writes the result into the threads file.
// emit(ev) streams { t:'delta'|'reset' } events to the page.
async function answerThread(base, item, choice, emit) {
  await prepareOrigin(base);
  const proj = resolveProjectDir(base);
  const addDirs = readDirs(base, proj);
  const warning = proj.stale ? `Linked project is missing (last seen at ${proj.lastKnownDir}), so this was answered without project context. Relink via 🔗 on the docs index.` : null;
  const onDelta = t => emit({ t: 'delta', text: t }), onReset = () => emit({ t: 'reset' });
  const fileEntry = (readThreadsFile(base) || {})[item.id];
  const history = fileEntry && Array.isArray(fileEntry.messages) ? fileEntry.messages : [];
  const own = loadSessions(base).threads[item.id];
  // Region boxes: the model gets a picture of the box (Claude opens the file; Codex gets it attached).
  const snap = await snapRegion(base, item.id, item.anchor || (fileEntry && fileEntry.anchor), item.view);
  const image = choice.backend === 'codex' ? snap : null;

  let r = null, sessionId = null;
  const version = docVersion(base);
  if (own && own.backend === choice.backend) {
    const docChanged = own.docAt !== version;
    r = await runModel(choice, { prompt: buildThreadPrompt(base, item, { followup: true, primed: true, projectDir: proj.dir, snap, docChanged }), resumeId: own.id, image, addDirs, onDelta, onReset });
    if (r.ok) sessionId = r.sessionId || own.id;
    else { console.log(`↻ resume failed for ${base}#${item.id} (${r.error}); starting a fresh thread session`); onReset(); }
  }
  if (!r || !r.ok) {
    // New thread, a backend switch, or a dead session: fork the doc's primed base session and
    // replay the thread's history so nothing is lost.
    const prompt = opts => buildThreadPrompt(base, item, Object.assign({ followup: history.length > 0, history, projectDir: proj.dir, snap }, opts));
    let baseId = await ensureBase(base, choice);
    if (baseId) {
      const tid = choice.backend === 'claude' ? crypto.randomUUID() : undefined;
      r = await runModel(choice, { prompt: prompt({ primed: true }), resumeId: baseId, fork: true, sessionId: tid, image, addDirs, onDelta, onReset });
      if (!r.ok) {
        console.log(`↻ fork from base failed for ${base} (${r.error}); re-priming`); onReset();
        await updateSessions(base, s => { if (s.bases[choice.backend] === baseId) delete s.bases[choice.backend]; });
        baseId = await ensureBase(base, choice);
        if (baseId) r = await runModel(choice, { prompt: prompt({ primed: true }), resumeId: baseId, fork: true, sessionId: choice.backend === 'claude' ? crypto.randomUUID() : undefined, image, addDirs, onDelta, onReset });
      }
    }
    if (!r || !r.ok) { onReset(); r = await runModel(choice, { prompt: prompt({ primed: false }), sessionId: choice.backend === 'claude' ? crypto.randomUUID() : undefined, image, addDirs, onDelta, onReset }); } // last resort: standalone
    if (r.ok) sessionId = r.sessionId;
  }
  if (!r.ok) return { ok: false, error: r.error, warning };

  // The bridge (not the model) writes the answer into the threads file, under the doc lock.
  const entry = await withQueue('doc:' + base, () => {
    if (!docExists(base)) return null;   // doc deleted while answering: don't resurrect its files
    const all = readThreadsFile(base);
    if (all === null) throw new Error('threads file is not valid JS; not overwriting it');
    const e = all[item.id] || { label: item.label, anchor: item.anchor, messages: [] };
    if (!Array.isArray(e.messages)) e.messages = [];
    item.questions.forEach(q => e.messages.push({ role: 'user', text: q }));
    e.messages.push({ role: 'claude', text: r.text, by: choice.label });
    all[item.id] = e;
    writeThreadsFile(base, all);
    if (sessionId) { const s = loadSessions(base); s.threads[item.id] = { backend: choice.backend, id: sessionId, docAt: version }; saveSessions(base, s); }
    return e;
  });
  if (!entry) return { ok: false, error: 'doc was deleted', warning };
  console.log(`✓ answered ${base}#${item.id} with ${choice.label} in ${r.secs}s`);
  return { ok: true, entry, warning };
}

/* ---------------------------------- server ---------------------------------- */
// Only answer requests addressed to this machine by name. A web page that rebinds its own domain
// to 127.0.0.1 (DNS rebinding) sends its own Host header and is refused, so it cannot read docs.
let PORT = 0;
const hostOk = req => LOOPBACK.test(String(req.headers.host || ''));
// Idle shutdown (ANNOT_IDLE_EXIT_MIN): open doc pages check in every minute; when none has for that
// long and no answer is being written, the helper exits and its port closes.
const IDLE_MIN = Number(process.env.ANNOT_IDLE_EXIT_MIN) || 0;
let lastSeen = Date.now();
if (IDLE_MIN > 0) setInterval(() => {
  if (activeSpawns === 0 && Date.now() - lastSeen > IDLE_MIN * 60 * 1000) { console.log(`· idle for ${IDLE_MIN} min, stopping`); process.exit(0); }
}, 30 * 1000).unref();
const server = http.createServer((req, res) => {
  if (!hostOk(req)) return send(res, 403, 'forbidden host');
  lastSeen = Date.now();
  const url = req.url.split('?')[0];
  if (url === '/__annot/ping') return sendJSON(res, 200, { ok: true, root: ROOT, v: 2 });
  if (url === '/__annot/models' && req.method === 'GET') return sendJSON(res, 200, getModels());

  const mutating = req.method === 'POST' && /^\/__annot\/(ask|prime|snap|set-project|delete|delete-thread)$/.test(url);
  if (mutating && !originOk(req)) return sendJSON(res, 403, { ok: false, error: 'cross-origin request rejected' });

  if (req.method === 'POST' && url === '/__annot/prime') {
    return readBody(req, 1e4, j => {
      if (!j || !safeBase(j.base) || !docExists(j.base)) return sendJSON(res, 400, { ok: false, error: 'bad request' });
      const choice = normalizeChoice(j);
      ensureBase(j.base, choice).catch(() => {});   // background; the page doesn't wait
      sendJSON(res, 200, { ok: true });
    });
  }

  // The page asks for a region's picture as soon as the box is drawn, so the card can show it.
  if (req.method === 'POST' && url === '/__annot/snap') {
    return readBody(req, 1e4, j => {
      if (!j || !safeBase(j.base) || !safeId(j.id) || !docExists(j.base)) return sendJSON(res, 400, { ok: false, error: 'bad request' });
      snapRegion(j.base, j.id, j.anchor, j.view).then(p => sendJSON(res, 200, p ? { ok: true } : { ok: false, error: 'no picture' }), e => sendJSON(res, 500, { ok: false, error: e.message }));
    });
  }

  if (req.method === 'POST' && url === '/__annot/ask') {
    return readBody(req, 5e6, j => {
      if (!j || !safeBase(j.base)) return sendJSON(res, 400, { ok: false, error: 'bad request' });
      const choice = normalizeChoice(j);
      // Legacy batch shape ({ base, batch:[{id,label,anchor,questions}] }) → plain JSON reply.
      const items = Array.isArray(j.batch) ? j.batch : [{ id: j.id, label: j.label, anchor: j.anchor, view: j.view, questions: j.questions, context: cleanContext(j.context) }];
      if (!items.length || !items.every(it => it && safeId(it.id) && Array.isArray(it.questions) && it.questions.length && it.questions.every(q => typeof q === 'string')))
        return sendJSON(res, 400, { ok: false, error: 'bad request' });
      const stream = !!j.stream && items.length === 1;
      if (stream) res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
      const emit = ev => { if (stream && !res.writableEnded) res.write(JSON.stringify(ev) + '\n'); };
      console.log(`→ ${items.length} thread(s) for ${j.base} via ${choice.label}`);
      (async () => {
        let last = { ok: true, error: null, warning: null };
        for (const item of items) {
          const r = await withQueue('thread:' + j.base + '#' + item.id, () => answerThread(j.base, item, choice, emit)).catch(e => ({ ok: false, error: e.message }));
          if (!r.ok) last = Object.assign({}, last, { ok: false, error: r.error });
          if (r.warning) last.warning = r.warning;
          if (r.entry) last.entry = r.entry;
        }
        return last;
      })().then(result => {
        if (stream) { emit(Object.assign({ t: 'done' }, result)); res.end(); }
        else sendJSON(res, 200, result);
      });
    });
  }

  if (req.method === 'POST' && url === '/__annot/delete-thread') {
    return readBody(req, 1e4, j => {
      if (!j || !safeBase(j.base) || !safeId(j.id)) return sendJSON(res, 400, { ok: false, error: 'bad request' });
      withQueue('doc:' + j.base, () => {
        const obj = readThreadsFile(j.base);
        if (obj === null) return { ok: false, error: 'threads file is not valid JS' };
        if (obj[j.id]) { delete obj[j.id]; writeThreadsFile(j.base, obj); }
        const s = loadSessions(j.base); if (s.threads[j.id]) { delete s.threads[j.id]; saveSessions(j.base, s); }
        try { fs.unlinkSync(snapPath(j.base, j.id)); } catch (e) {}
        console.log(`✗ deleted thread ${j.base}#${j.id}`);
        return { ok: true };
      }).then(r => sendJSON(res, 200, r), e => sendJSON(res, 500, { ok: false, error: e.message }));
    });
  }

  if (req.method === 'POST' && url === '/__annot/set-project') {
    return readBody(req, 1e4, j => {
      if (!j || !safeBase(j.base) || typeof j.dir !== 'string' || !j.dir.trim()) return sendJSON(res, 400, { ok: false, error: 'bad request' });
      withQueue('doc:' + j.base, () => {
        const { dir, git } = linkProject(j.base, j.dir);
        console.log(`✓ ${j.base} now grounded in ${dir}` + (git ? ` (branch ${git.branch || '(detached)'})` : ''));
        return { ok: true, dir };
      }).then(r => sendJSON(res, 200, r), e => sendJSON(res, /^not a directory/.test(e.message) ? 400 : 500, { ok: false, error: e.message }));
    });
  }

  if (req.method === 'POST' && url === '/__annot/delete') {
    return readBody(req, 1e4, j => {
      if (!j || !safeBase(j.base)) return sendJSON(res, 400, { ok: false, error: 'bad request' });
      withQueue('doc:' + j.base, () => {
        for (const suffix of ['.md', '.html', '.htm', '-threads.js', '-questions.json', '.sessions.json', '.project.json', '.origin.json', '.origin.md']) {
          try { fs.unlinkSync(path.join(ROOT, j.base + suffix)); } catch (e) {}
        }
        fs.rmSync(path.join(SNAP_DIR, j.base), { recursive: true, force: true });
        console.log(`✗ deleted ${j.base}`);
        return { ok: true };
      }).then(r => sendJSON(res, 200, r), e => sendJSON(res, 500, { ok: false, error: e.message }));
    });
  }

  if (req.method === 'GET') {
    if ((url === '/' || url === '/index.html') && !fs.existsSync(path.join(ROOT, 'index.html'))) return send(res, 200, generateIndex(), 'text/html');
    return serveStatic(req, res);
  }
  send(res, 405, 'method not allowed');
});

/* ---------- pick the doc to open, open a browser, find a free port ---------- */
function argDoc() { // open a specific doc only if one was passed on the command line
  const a = process.argv.slice(2).find(x => /\.(html?|md)$/i.test(x));
  return (a && fs.existsSync(path.join(ROOT, path.basename(a)))) ? path.basename(a).replace(/\.md$/i, '') : null;
}
function esc2(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
// Every doc the helper serves: the docs folder, then each mounted project folder ("@name" links).
function listDocs() {
  const out = [];
  const scan = (dir, prefix, group) => {
    let names; try { names = fs.readdirSync(dir); } catch (e) { return; }
    const seen = new Set();
    for (const f of names) {
      const m = f.match(/^(.+)\.(md|html?)$/i);
      if (!m || /^(index|readme)$/i.test(m[1]) || f.endsWith('.origin.md') || seen.has(m[1])) continue;
      if (m[2].toLowerCase() === 'md') {
        let head = ''; try { head = fs.readFileSync(path.join(dir, f), 'utf8').slice(0, 600); } catch (e) {}
        if (!/^﻿?---\r?\n[\s\S]*?\btitle\s*:/.test(head)) continue;   // only kit docs (front matter with a title), not READMEs or notes
      } else if (names.includes(m[1] + '.md')) continue;   // the Markdown version wins
      seen.add(m[1]);
      const full = path.join(dir, f);
      let title = m[1];
      try {
        const head = fs.readFileSync(full, 'utf8').slice(0, 4000);
        const t = head.match(/^\s*title\s*:\s*(.+)$/m) || head.match(/<title>([^<]+)<\/title>/i) || head.match(/^#\s+(.+)$/m);
        if (t) title = t[1].trim().replace(/^(["'])(.*)\1$/, '$2');
      } catch (e) {}
      out.push({ base: prefix + m[1], href: '/' + prefix.split('/').map(encodeURIComponent).join('/') + encodeURIComponent(m[1]) + (/^html?$/i.test(m[2]) ? '.' + m[2] : ''), title, kind: m[2].toLowerCase(), m: fs.statSync(full).mtimeMs, group });
    }
  };
  scan(ROOT, '', '');
  for (const f of fs.readdirSync(ROOT)) {
    if (!/^@[A-Za-z0-9._-]+$/.test(f)) continue;
    let target = ''; try { target = fs.realpathSync(path.join(ROOT, f)); } catch (e) { continue; }
    scan(path.join(ROOT, f), f + '/', JSON.stringify([f.slice(1), target.replace(os.homedir(), '~')]));
  }
  return out.sort((a, b) => b.m - a.m);
}
function generateIndex() {
  const docs = listDocs();
  const groups = new Map([['', []]]);
  for (const d of docs) { if (!groups.has(d.group)) groups.set(d.group, []); groups.get(d.group).push(d); }
  const row = d => {
    const linked = readJSON(sidecarPath(d.base, 'project'), null);
    let note = '';
    if (linked && linked.dir) {
      const proj = resolveProjectDir(d.base);
      note = proj.stale ? `<span class="bad">Folder moved or missing</span>`
        : `<span title="${esc2(proj.dir)}">${esc2(path.basename(proj.dir))}</span>`;
    }
    const when = new Date(d.m), thisYear = when.getFullYear() === new Date().getFullYear();
    const date = when.toLocaleDateString(undefined, thisYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
    return `<li data-q="${esc2((d.title + ' ' + d.base).toLowerCase())}">`
      + `<a href="${d.href}"><span class="t">${esc2(d.title)}</span>${note ? `<span class="s">${note}</span>` : ''}</a>`
      + `<span class="d">${esc2(date)}</span>`
      + `<span class="x"><button class="link" data-base="${esc2(d.base)}" title="Link the project folder this doc is about">Link folder</button>`
      + `<button class="del" data-base="${esc2(d.base)}" title="Delete this doc">Delete</button></span></li>`;
  };
  const sections = [...groups].filter(([, list]) => list.length).map(([g, list]) =>
    `<section>` + (g ? (([name, where]) => `<h2>${esc2(name)}<small>${esc2(where)}</small></h2>`)(JSON.parse(g)) : '') + `<ul class="doc-list">${list.map(row).join('')}</ul></section>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Annotated docs</title>
<link rel="stylesheet" href="/_kit/doc.css"></head>
<body><main><h1>Annotated docs</h1><p class="meta"><span>${docs.length} docs</span></p>
<p>Open a doc, select something, and ask. The answer appears beside it.</p>
<input class="doc-filter" type="search" placeholder="Filter docs" aria-label="Filter docs" autofocus>
${sections || '<p>No docs yet. Ask Claude to make one.</p>'}
<p class="doc-none" hidden>No doc matches.</p></main>
<script>
const filter = document.querySelector('.doc-filter');
filter.addEventListener('input', () => {
  const q = filter.value.trim().toLowerCase(); let shown = 0;
  document.querySelectorAll('.doc-list li').forEach(li => { const on = !q || li.dataset.q.includes(q); li.hidden = !on; if (on) shown++; });
  document.querySelectorAll('main section').forEach(sec => { sec.hidden = !sec.querySelector('li:not([hidden])'); });
  document.querySelector('.doc-none').hidden = shown > 0;
});
document.querySelectorAll('button.link').forEach(btn => btn.addEventListener('click', () => {
  const dir = prompt('Full path of the project folder this doc is about:');
  if (!dir) return;
  fetch('/__annot/set-project', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ base: btn.dataset.base, dir }) })
    .then(r => r.json()).then(j => { if (j.ok) location.reload(); else alert('Could not link: ' + (j.error || 'unknown error')); })
    .catch(() => alert('Could not link. Is the helper still running?'));
}));
document.querySelectorAll('button.del').forEach(btn => btn.addEventListener('click', () => {
  if (!confirm('Delete "' + btn.dataset.base + '" and its comments?')) return;
  fetch('/__annot/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ base: btn.dataset.base }) })
    .then(r => r.json()).then(j => { if (j.ok) btn.closest('li').remove(); else alert('Could not delete: ' + (j.error || 'unknown error')); })
    .catch(() => alert('Could not delete. Is the helper still running?'));
}));
</script></body></html>`;
}
function urlFor(port, doc) { return `http://127.0.0.1:${port}/` + (doc ? encodeURIComponent(doc) : ''); }
function openBrowser(url) {
  if (process.env.ANNOT_NO_OPEN) return;   // for automated/headless use
  const p = process.platform;
  const cmd = p === 'darwin' ? 'open' : p === 'win32' ? 'cmd' : 'xdg-open';
  const args = p === 'win32' ? ['/c', 'start', '', url] : [url];
  try { spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref(); } catch (e) {}
}
function probe(port, cb) { // 'free' | 'ours' | 'other'
  const req = http.get({ host: '127.0.0.1', port, path: '/__annot/ping', timeout: 700 }, res => {
    let d = ''; res.on('data', c => d += c); res.on('end', () => { try { const j = JSON.parse(d); cb(j.ok && j.root === ROOT ? 'ours' : 'other'); } catch (e) { cb('other'); } });
  });
  req.on('error', e => cb(e.code === 'ECONNREFUSED' ? 'free' : 'other'));
  req.on('timeout', () => { req.destroy(); cb('other'); });
}
function findPort(port, cb, tries) {
  tries = tries || 0;
  probe(port, state => {
    if (state === 'free') cb({ n: port });
    else if (state === 'ours') cb({ n: port, ours: true });    // a bridge for THIS folder is already up
    else if (tries < 12) findPort(port + 1, cb, tries + 1);
    else cb({ n: port });
  });
}
function onListen(port) {
  PORT = port;
  SELF_ORIGIN = `http://127.0.0.1:${port}`;
  setImmediate(() => { const m = getModels(); console.log(`  Claude: ${m.claude.available ? 'ready' : m.claude.reason} · Codex: ${m.codex.available ? 'ready' : m.codex.reason}`); });
  const link = urlFor(port, argDoc() || '');   // a specific doc if passed, else the index
  console.log(`\n  ✦ Annotate bridge is live: ${ROOT}`);
  console.log(`  Opening ${link}`);
  console.log(`  Mark + type a question → the answer appears automatically.`);
  console.log(`  Close this window to stop.\n`);
  openBrowser(link);
}
function runLinkCommand() {
  const base = LINK.doc ? path.basename(LINK.doc).replace(/\.(html?|md)$/i, '') : '';
  const fail = msg => { console.error(`✗ link failed: ${msg}\n  usage: node annotate-bridge.js --link <path/to/doc.html> <source-folder>`); process.exit(1); };
  if (!LINK.doc || !LINK.dir || !LINK.dir.trim()) fail('missing doc or folder');
  if (!safeBase(base)) fail(`bad doc name "${base}"`);
  if (!docExists(base)) fail(`no doc "${base}" (.md or .html) in ${ROOT}`);
  try {
    const { dir, git } = linkProject(base, LINK.dir);
    console.log(`✓ linked ${base} → ${dir}` + (git ? ` (git, branch ${git.branch || '(detached)'})` : ' (not a git repo)'));
    process.exit(0);
  } catch (e) { fail(e.message); }
}
if (LINK) runLinkCommand();
else findPort(PREFERRED, sel => {
  if (sel.ours) { console.log(`Bridge already running on ${sel.n}, opening…`); openBrowser(urlFor(sel.n, argDoc() || '')); process.exit(0); }
  server.listen(sel.n, '127.0.0.1', () => onListen(sel.n));
});

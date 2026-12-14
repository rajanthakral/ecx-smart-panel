import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  deleteCloudImage,
  getPhotoStorageStatus,
  listCloudImages,
  offloadDeckImages,
  persistImageDataUrl,
} from './server/photoStorage.mjs';
import {
  getSheetsSyncStatus,
  pushStoreToGoogleSheet,
  restoreStoreFromGoogleSheet,
} from './server/sheetsSync.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const DIST_DIR = path.join(__dirname, 'dist');

// Load local .env file if present (never committed to GitHub)
const ENV_PATH = path.join(__dirname, '.env');
if (fs.existsSync(ENV_PATH)) {
  const lines = fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      if (k && !(k in process.env)) process.env[k] = v;
    }
  }
}

const PORT = Number(process.env.PORT || 5180);
const CODE_TTL_MS = 2 * 60 * 1000;

function hashPasscode(passcode) {
  return crypto.createHash('sha256').update(String(passcode)).digest('hex');
}

function createInitialStore() {
  return {
    teachers: [
      {
        id: 't-prateek',
        name: 'Prateek Sir',
        subject: 'Physics',
        passcodeHash: hashPasscode('5455'),
        isAdmin: true,
        accentColor: '#f59e0b',
        boardTheme: 'dark',
        defaultLayout: 'split',
        canvasBg: 'grid',
        greeting: 'Empirical ConceptX — Focus, Solve & Beat the Clock!',
      },
    ],
    decks: {
      't-prateek': [
        {
          id: 'deck-prateek-1',
          title: 'Physics & Concept Sprint',
          updatedAt: Date.now(),
          questions: [
            {
              id: 'q-p-init-1',
              title: 'Speed, Distance & Time',
              subject: 'Physics',
              prompt:
                'A train travels 120 km at a uniform speed in 2 hours. If its speed increases by 20 km/h, how long will it take to cover 240 km?',
              correctAnswer: '3 hours',
              hint: 'First find original speed: 120 ÷ 2.',
              explanation: 'Original speed = 60 km/h. New speed = 80 km/h. Time = 240 ÷ 80 = 3 hours.',
              timerSeconds: 45,
              points: 10,
            },
          ],
        },
      ],
    },
  };
}

function ensureStore() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial = createInitialStore();
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
    if (!Array.isArray(parsed.teachers) || parsed.teachers.length === 0) {
      throw new Error('Invalid store');
    }
    return parsed;
  } catch {
    const initial = createInitialStore();
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
}

let store = ensureStore();

function saveStore(logEvent = null) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
  pushStoreToGoogleSheet(store, logEvent).catch(() => {});
}

// Active sessions, single-use codes & real-time SSE listeners
const activeTokens = new Map(); // token -> teacherId
const pendingCodes = new Map(); // code -> { teacherId, deckId, expiresAt }
const failedAttempts = new Map(); // ip -> { count, blockedUntil }
const sseClients = new Map(); // teacherId -> Set<ServerResponse>
const teacherSyncVersions = new Map(); // teacherId -> number
const teacherPanelState = new Map(); // teacherId -> live panel & remote control state

function bumpTeacherSync(teacherId, eventType, payload = {}) {
  const version = Date.now();
  teacherSyncVersions.set(teacherId, version);
  const clients = sseClients.get(teacherId);
  if (clients && clients.size > 0) {
    const msg = `event: ${eventType}\ndata: ${JSON.stringify({ version, ...payload })}\n\n`;
    for (const res of clients) {
      try {
        res.write(msg);
      } catch {
        clients.delete(res);
      }
    }
  }
  return version;
}

function getAllReferencedImageUrls() {
  const set = new Set();
  for (const deckList of Object.values(store.decks || {})) {
    for (const deck of deckList || []) {
      for (const q of deck.questions || []) {
        if (q.imageDataUrl) set.add(q.imageDataUrl);
        if (q.solutionImageDataUrl) set.add(q.solutionImageDataUrl);
      }
    }
  }
  return set;
}

async function cleanupOrphanedUrls(candidateUrls) {
  if (!candidateUrls || candidateUrls.length === 0) return;
  const stillUsed = getAllReferencedImageUrls();
  for (const url of candidateUrls) {
    if (url && !stillUsed.has(url)) {
      await deleteCloudImage({ url }, UPLOADS_DIR).catch(() => {});
    }
  }
}

function collectDeckUrls(deck) {
  const urls = [];
  for (const q of deck?.questions || []) {
    if (q.imageDataUrl) urls.push(q.imageDataUrl);
    if (q.solutionImageDataUrl) urls.push(q.solutionImageDataUrl);
  }
  return urls;
}

function pruneExpiredCodes() {
  const now = Date.now();
  for (const [code, entry] of pendingCodes.entries()) {
    if (entry.expiresAt <= now) {
      pendingCodes.delete(code);
    }
  }
}

function publicTeacher(t) {
  return {
    id: t.id,
    name: t.name,
    subject: t.subject,
    isAdmin: Boolean(t.isAdmin || t.id === 't-prateek'),
    accentColor: t.accentColor,
    boardTheme: t.boardTheme,
    defaultLayout: t.defaultLayout,
    canvasBg: t.canvasBg,
    greeting: t.greeting || '',
  };
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

function readJsonBody(req, maxBytes = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function getAuthTeacher(req, tokenOverride = '') {
  const auth = req.headers.authorization || '';
  const token = tokenOverride || (auth.startsWith('Bearer ') ? auth.slice(7).trim() : '');
  if (!token) return null;
  const teacherId = activeTokens.get(token);
  if (!teacherId) return null;
  return store.teachers.find((t) => t.id === teacherId) || null;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const method = req.method || 'GET';

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  if (method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  try {
    // 0. Real-Time SSE Stream for live Mobile -> Smart Panel sync
    if (pathname === '/api/events' && method === 'GET') {
      const token = url.searchParams.get('token') || '';
      const teacher = getAuthTeacher(req, token);
      if (!teacher) return sendJson(res, 401, { error: 'Unauthorized' });

      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      res.write(`event: ready\ndata: ${JSON.stringify({ version: teacherSyncVersions.get(teacher.id) || Date.now() })}\n\n`);

      let set = sseClients.get(teacher.id);
      if (!set) {
        set = new Set();
        sseClients.set(teacher.id, set);
      }
      set.add(res);

      const ping = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(ping);
        }
      }, 20000);

      req.on('close', () => {
        clearInterval(ping);
        set.delete(res);
      });
      return;
    }

    // Live polling fallback endpoint for Smart Panel
    if (pathname === '/api/panel/sync' && method === 'GET') {
      const teacher = getAuthTeacher(req);
      if (!teacher) return sendJson(res, 401, { error: 'Unauthorized' });
      const deckId = url.searchParams.get('deckId') || '';
      const since = Number(url.searchParams.get('since') || '0');
      const currentVersion = teacherSyncVersions.get(teacher.id) || 0;
      if (since && currentVersion <= since) {
        return sendJson(res, 200, { changed: false, version: currentVersion });
      }
      const decks = store.decks[teacher.id] || [];
      const deck = decks.find((d) => d.id === deckId) || decks[0] || null;
      return sendJson(res, 200, {
        changed: true,
        version: currentVersion,
        teacher: publicTeacher(teacher),
        deck,
        remote: teacherPanelState.get(teacher.id) || null,
        allDecks: decks.map((d) => ({ id: d.id, title: d.title, count: d.questions.length })),
      });
    }

    // Push a chosen deck immediately to the already-unlocked Smart Panel
    if (pathname === '/api/panel/push-live' && method === 'POST') {
      const teacher = getAuthTeacher(req);
      if (!teacher) return sendJson(res, 401, { error: 'Unauthorized' });
      const body = await readJsonBody(req);
      const decks = store.decks[teacher.id] || [];
      const deck = decks.find((d) => d.id === body.deckId) || decks[0];
      if (!deck) return sendJson(res, 404, { error: 'Lesson deck not found.' });

      const qIdx = Math.max(
        0,
        Math.min(deck.questions.length - 1, Number(body.questionIndex) || 0)
      );
      const prevState = teacherPanelState.get(teacher.id);
      const nextState = {
        deckId: deck.id,
        deckTitle: deck.title,
        questionIndex: qIdx,
        totalQuestions: deck.questions.length,
        timerRunning: false,
        isChecked: false,
        panelUnlocked: prevState?.panelUnlocked ?? true,
        commandSeq: Date.now(),
        command: 'jump',
        updatedAt: Date.now(),
      };
      teacherPanelState.set(teacher.id, nextState);

      bumpTeacherSync(teacher.id, 'force_deck', { deck, remote: nextState });
      return sendJson(res, 200, { ok: true, deckTitle: deck.title, remote: nextState });
    }

    // Office / Phone Remote Control -> Classroom Smart Panel
    if (pathname === '/api/panel/remote' && method === 'POST') {
      const teacher = getAuthTeacher(req);
      if (!teacher) return sendJson(res, 401, { error: 'Unauthorized' });
      const body = await readJsonBody(req);
      const action = String(body.action || 'jump');
      const decks = store.decks[teacher.id] || [];
      const prevState = teacherPanelState.get(teacher.id);
      const targetDeckId = body.deckId || prevState?.deckId || decks[0]?.id;
      const deck = decks.find((d) => d.id === targetDeckId) || decks[0];
      if (!deck) return sendJson(res, 404, { error: 'Lesson deck not found.' });

      const total = Math.max(1, deck.questions.length);
      let nextIdx =
        prevState && prevState.deckId === deck.id ? Number(prevState.questionIndex) || 0 : 0;

      if (action === 'prev') {
        nextIdx = Math.max(0, nextIdx - 1);
      } else if (action === 'next') {
        nextIdx = Math.min(total - 1, nextIdx + 1);
      } else if (action === 'jump') {
        nextIdx = Math.max(0, Math.min(total - 1, Number(body.questionIndex) || 0));
      }

      const nextState = {
        deckId: deck.id,
        deckTitle: deck.title,
        questionIndex: nextIdx,
        totalQuestions: total,
        timerRunning: prevState?.timerRunning ?? false,
        isChecked: prevState?.isChecked ?? false,
        panelUnlocked: action === 'lock_panel' ? false : (prevState?.panelUnlocked ?? true),
        commandSeq: (prevState?.commandSeq || 0) + 1,
        command: action,
        updatedAt: Date.now(),
      };
      teacherPanelState.set(teacher.id, nextState);

      const version = bumpTeacherSync(teacher.id, 'remote_command', {
        remote: nextState,
        deck,
      });
      return sendJson(res, 200, { ok: true, version, remote: nextState, deck });
    }

    // Unlocked Smart Panel reports current slide / timer status back to Teacher Mobile Portal
    if (pathname === '/api/panel/report-state' && method === 'POST') {
      const teacher = getAuthTeacher(req);
      if (!teacher) return sendJson(res, 401, { error: 'Unauthorized' });
      const body = await readJsonBody(req);
      const prevState = teacherPanelState.get(teacher.id);
      const decks = store.decks[teacher.id] || [];
      const deck = decks.find((d) => d.id === body.deckId) || decks[0];

      const nextState = {
        deckId: String(body.deckId || prevState?.deckId || deck?.id || ''),
        deckTitle: String(body.deckTitle || deck?.title || prevState?.deckTitle || ''),
        questionIndex: Math.max(0, Number(body.questionIndex) || 0),
        totalQuestions: Math.max(1, Number(body.totalQuestions) || deck?.questions.length || 1),
        timerRunning: Boolean(body.timerRunning),
        isChecked: Boolean(body.isChecked),
        panelUnlocked: body.panelUnlocked !== false,
        commandSeq: prevState?.commandSeq || 0,
        command: prevState?.command || null,
        updatedAt: Date.now(),
      };
      teacherPanelState.set(teacher.id, nextState);

      // Push lightweight panel_state SSE directly without bumping syncVersion so panel doesn't re-pull itself
      const clients = sseClients.get(teacher.id);
      if (clients && clients.size > 0) {
        const msg = `event: panel_state\ndata: ${JSON.stringify({ remote: nextState })}\n\n`;
        for (const clientRes of clients) {
          try {
            clientRes.write(msg);
          } catch {
            clients.delete(clientRes);
          }
        }
      }
      return sendJson(res, 200, { ok: true, remote: nextState });
    }

    // Cloud & Storage status
    if (pathname === '/api/cloud/status' && method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        googleSheet: getSheetsSyncStatus(),
        photoStorage: getPhotoStorageStatus(),
      });
    }

    if (pathname === '/api/cloud/sync-now' && method === 'POST') {
      const result = await pushStoreToGoogleSheet(store, {
        action: 'MANUAL_SYNC',
        teacherId: '',
        teacherName: 'Admin',
        deckId: '',
        deckTitle: '',
      });
      return sendJson(res, 200, {
        result,
        googleSheet: getSheetsSyncStatus(),
        photoStorage: getPhotoStorageStatus(),
      });
    }

    if (pathname === '/api/photos/upload' && method === 'POST') {
      const teacher = getAuthTeacher(req);
      if (!teacher) return sendJson(res, 401, { error: 'Unauthorized' });
      const body = await readJsonBody(req);
      if (!body.dataUrl || typeof body.dataUrl !== 'string') {
        return sendJson(res, 400, { error: 'Missing image dataUrl.' });
      }
      const urlOut = await persistImageDataUrl(body.dataUrl, body.prefix || teacher.id, UPLOADS_DIR);
      return sendJson(res, 200, { url: urlOut, storage: getPhotoStorageStatus() });
    }

    // Serve local fallback photos from /uploads/*
    if (pathname.startsWith('/uploads/') && method === 'GET') {
      const safeName = path.basename(pathname.slice('/uploads/'.length));
      const imgPath = path.join(UPLOADS_DIR, safeName);
      if (safeName && fs.existsSync(imgPath) && fs.statSync(imgPath).isFile()) {
        const ext = path.extname(imgPath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'image/png',
          'Cache-Control': 'public, max-age=31536000',
        });
        fs.createReadStream(imgPath).pipe(res);
        return;
      }
      return sendJson(res, 404, { error: 'Photo not found' });
    }

    // 1. List public teacher profiles
    if (pathname === '/api/teachers' && method === 'GET') {
      return sendJson(res, 200, {
        teachers: store.teachers.map(publicTeacher),
      });
    }

    // 2. Teacher Login
    if (pathname === '/api/teachers/login' && method === 'POST') {
      const body = await readJsonBody(req);
      const teacher = store.teachers.find((t) => t.id === body.teacherId);
      if (!teacher) {
        return sendJson(res, 404, { error: 'Teacher profile not found.' });
      }
      if (teacher.passcodeHash !== hashPasscode(body.passcode || '')) {
        return sendJson(res, 401, { error: 'Incorrect teacher passcode.' });
      }
      const token = crypto.randomBytes(24).toString('hex');
      activeTokens.set(token, teacher.id);
      return sendJson(res, 200, {
        token,
        teacher: publicTeacher(teacher),
        decks: store.decks[teacher.id] || [],
        remote: teacherPanelState.get(teacher.id) || null,
      });
    }

    // 2b. Restore current teacher workspace from auth token
    if (pathname === '/api/teachers/me' && method === 'GET') {
      const teacher = getAuthTeacher(req);
      if (!teacher) return sendJson(res, 401, { error: 'Unauthorized' });
      return sendJson(res, 200, {
        teacher: publicTeacher(teacher),
        decks: store.decks[teacher.id] || [],
        remote: teacherPanelState.get(teacher.id) || null,
      });
    }

    // 3. Change own passcode (any authenticated teacher)
    if (pathname === '/api/teachers/change-passcode' && method === 'PUT') {
      const teacher = getAuthTeacher(req);
      if (!teacher) return sendJson(res, 401, { error: 'Unauthorized' });
      const body = await readJsonBody(req);
      const oldPass = String(body.oldPasscode || '').trim();
      const newPass = String(body.newPasscode || '').trim();
      if (teacher.passcodeHash !== hashPasscode(oldPass)) {
        return sendJson(res, 401, { error: 'Current passcode is incorrect.' });
      }
      if (newPass.length < 4) {
        return sendJson(res, 400, { error: 'New passcode must be at least 4 characters.' });
      }
      teacher.passcodeHash = hashPasscode(newPass);
      saveStore({
        action: 'CHANGE_PASSCODE',
        teacherId: teacher.id,
        teacherName: teacher.name,
        deckId: '',
        deckTitle: '',
      });
      return sendJson(res, 200, { ok: true });
    }

    // 4. Update authenticated teacher's custom interface
    if (pathname === '/api/teachers/profile' && method === 'PUT') {
      const teacher = getAuthTeacher(req);
      if (!teacher) return sendJson(res, 401, { error: 'Unauthorized' });
      const body = await readJsonBody(req);
      if (body.name) teacher.name = String(body.name).trim();
      if (body.subject !== undefined) teacher.subject = String(body.subject).trim();
      if (body.accentColor) teacher.accentColor = String(body.accentColor);
      if (body.boardTheme === 'dark' || body.boardTheme === 'light') {
        teacher.boardTheme = body.boardTheme;
      }
      if (body.defaultLayout) teacher.defaultLayout = body.defaultLayout;
      if (body.canvasBg) teacher.canvasBg = body.canvasBg;
      if (body.greeting !== undefined) teacher.greeting = String(body.greeting).trim();
      saveStore();
      bumpTeacherSync(teacher.id, 'profile_updated', { teacher: publicTeacher(teacher) });
      return sendJson(res, 200, { teacher: publicTeacher(teacher) });
    }

    // ==================== ADMIN ENDPOINTS (Prateek Sir) ====================
    if (pathname === '/api/admin/teachers' && method === 'POST') {
      const admin = getAuthTeacher(req);
      if (!admin || !publicTeacher(admin).isAdmin) {
        return sendJson(res, 403, { error: 'Admin access required.' });
      }
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      const subject = String(body.subject || 'General').trim();
      const passcode = String(body.passcode || '').trim();
      if (!name || passcode.length < 4) {
        return sendJson(res, 400, {
          error: 'Teacher name and at least a 4-character passcode are required.',
        });
      }
      const id = `t-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${crypto.randomBytes(2).toString('hex')}`;
      const newTeacher = {
        id,
        name,
        subject,
        passcodeHash: hashPasscode(passcode),
        isAdmin: Boolean(body.isAdmin),
        accentColor: body.accentColor || '#f59e0b',
        boardTheme: body.boardTheme === 'light' ? 'light' : 'dark',
        defaultLayout: body.defaultLayout || 'split',
        canvasBg: body.canvasBg || 'grid',
        greeting: String(body.greeting || `Welcome to ${name}'s Class!`).trim(),
      };
      store.teachers.push(newTeacher);
      store.decks[id] = [
        {
          id: `deck-${id}-1`,
          title: `${name}'s Lesson 1`,
          updatedAt: Date.now(),
          questions: [
            {
              id: `q-init-${Date.now()}`,
              title: 'Question 1',
              subject,
              prompt: 'Upload a PDF or edit this question to get started.',
              correctAnswer: '',
              hint: '',
              explanation: '',
              timerSeconds: 45,
              points: 10,
            },
          ],
        },
      ];
      saveStore({
        action: 'ADMIN_ADD_TEACHER',
        teacherId: newTeacher.id,
        teacherName: newTeacher.name,
        deckId: '',
        deckTitle: '',
      });
      return sendJson(res, 201, {
        teacher: publicTeacher(newTeacher),
        teachers: store.teachers.map(publicTeacher),
      });
    }

    if (pathname.startsWith('/api/admin/teachers/') && pathname.endsWith('/passcode') && method === 'PUT') {
      const admin = getAuthTeacher(req);
      if (!admin || !publicTeacher(admin).isAdmin) {
        return sendJson(res, 403, { error: 'Admin access required.' });
      }
      const targetId = pathname.slice('/api/admin/teachers/'.length, -'/passcode'.length);
      const target = store.teachers.find((t) => t.id === targetId);
      if (!target) return sendJson(res, 404, { error: 'Teacher not found.' });
      const body = await readJsonBody(req);
      const newPass = String(body.newPasscode || '').trim();
      if (newPass.length < 4) {
        return sendJson(res, 400, { error: 'Passcode must be at least 4 characters.' });
      }
      target.passcodeHash = hashPasscode(newPass);
      saveStore({
        action: 'ADMIN_RESET_PASSCODE',
        teacherId: target.id,
        teacherName: target.name,
        deckId: '',
        deckTitle: '',
      });
      return sendJson(res, 200, { ok: true });
    }

    if (pathname.startsWith('/api/admin/teachers/') && method === 'DELETE') {
      const admin = getAuthTeacher(req);
      if (!admin || !publicTeacher(admin).isAdmin) {
        return sendJson(res, 403, { error: 'Admin access required.' });
      }
      const targetId = pathname.slice('/api/admin/teachers/'.length);
      if (targetId === admin.id) {
        return sendJson(res, 400, { error: 'Admin cannot remove their own account.' });
      }
      const target = store.teachers.find((t) => t.id === targetId);
      if (!target) return sendJson(res, 404, { error: 'Teacher not found.' });

      const removedUrls = [];
      for (const d of store.decks[targetId] || []) {
        removedUrls.push(...collectDeckUrls(d));
      }
      store.teachers = store.teachers.filter((t) => t.id !== targetId);
      delete store.decks[targetId];
      // Revoke tokens for deleted teacher
      for (const [tok, tid] of activeTokens.entries()) {
        if (tid === targetId) activeTokens.delete(tok);
      }
      saveStore({
        action: 'ADMIN_REMOVE_TEACHER',
        teacherId: targetId,
        teacherName: target.name,
        deckId: '',
        deckTitle: '',
      });
      cleanupOrphanedUrls(removedUrls).catch(() => {});
      return sendJson(res, 200, { teachers: store.teachers.map(publicTeacher) });
    }

    // List all Cloudinary & local photos (Admin only)
    if (pathname === '/api/admin/photos' && method === 'GET') {
      const admin = getAuthTeacher(req);
      if (!admin || !publicTeacher(admin).isAdmin) {
        return sendJson(res, 403, { error: 'Admin access required.' });
      }
      const data = await listCloudImages(UPLOADS_DIR, getAllReferencedImageUrls());
      return sendJson(res, 200, data);
    }

    // Delete specific photo from Cloudinary/local and unlink from any question if requested
    if (pathname === '/api/admin/photos/delete' && method === 'POST') {
      const teacher = getAuthTeacher(req);
      if (!teacher) return sendJson(res, 401, { error: 'Unauthorized' });
      const body = await readJsonBody(req);
      const delRes = await deleteCloudImage(
        { url: body.url, publicId: body.publicId },
        UPLOADS_DIR
      );
      if (!delRes.ok) {
        return sendJson(res, 500, { error: delRes.error || 'Failed to delete photo.' });
      }
      // Unlink deleted URL from decks if present
      if (body.url) {
        let changed = false;
        for (const deckList of Object.values(store.decks || {})) {
          for (const deck of deckList || []) {
            for (const q of deck.questions || []) {
              if (q.imageDataUrl === body.url) {
                delete q.imageDataUrl;
                changed = true;
              }
              if (q.solutionImageDataUrl === body.url) {
                delete q.solutionImageDataUrl;
                changed = true;
              }
            }
          }
        }
        if (changed) saveStore();
      }
      return sendJson(res, 200, { ok: true, result: delRes });
    }

    // Delete all unused Cloudinary/local photos at once (Admin only)
    if (pathname === '/api/admin/photos/cleanup-unused' && method === 'POST') {
      const admin = getAuthTeacher(req);
      if (!admin || !publicTeacher(admin).isAdmin) {
        return sendJson(res, 403, { error: 'Admin access required.' });
      }
      const { items } = await listCloudImages(UPLOADS_DIR, getAllReferencedImageUrls());
      const unused = items.filter((it) => !it.inUse);
      let deletedCount = 0;
      for (const it of unused) {
        const resDel = await deleteCloudImage(
          { url: it.url, publicId: it.publicId },
          UPLOADS_DIR
        );
        if (resDel.ok) deletedCount++;
      }
      const refreshed = await listCloudImages(UPLOADS_DIR, getAllReferencedImageUrls());
      return sendJson(res, 200, { ok: true, deletedCount, ...refreshed });
    }

    // Batch delete selected photos OR all photos (Admin only)
    if (pathname === '/api/admin/photos/delete-batch' && method === 'POST') {
      const admin = getAuthTeacher(req);
      if (!admin || !publicTeacher(admin).isAdmin) {
        return sendJson(res, 403, { error: 'Admin access required.' });
      }
      const body = await readJsonBody(req);
      let targets = Array.isArray(body.items) ? body.items : [];
      if (body.deleteAll) {
        const listed = await listCloudImages(UPLOADS_DIR, getAllReferencedImageUrls());
        targets = listed.items.map((it) => ({ url: it.url, publicId: it.publicId }));
      }

      const deletedUrls = new Set();
      let deletedCount = 0;
      for (const item of targets) {
        const resDel = await deleteCloudImage(
          { url: item.url, publicId: item.publicId },
          UPLOADS_DIR
        );
        if (resDel.ok) {
          deletedCount++;
          if (item.url) deletedUrls.add(item.url);
        }
      }

      if (deletedUrls.size > 0) {
        let changed = false;
        for (const deckList of Object.values(store.decks || {})) {
          for (const deck of deckList || []) {
            for (const q of deck.questions || []) {
              if (q.imageDataUrl && deletedUrls.has(q.imageDataUrl)) {
                delete q.imageDataUrl;
                changed = true;
              }
              if (q.solutionImageDataUrl && deletedUrls.has(q.solutionImageDataUrl)) {
                delete q.solutionImageDataUrl;
                changed = true;
              }
            }
          }
        }
        if (changed) saveStore();
      }

      const refreshed = await listCloudImages(UPLOADS_DIR, getAllReferencedImageUrls());
      return sendJson(res, 200, { ok: true, deletedCount, ...refreshed });
    }

    // 5. Save / Update a Deck (auto-uploads new images & auto-cleans removed ones + broadcasts live!)
    if (pathname === '/api/decks/save' && method === 'POST') {
      const teacher = getAuthTeacher(req);
      if (!teacher) return sendJson(res, 401, { error: 'Unauthorized' });
      const body = await readJsonBody(req);
      const deck = body.deck;
      if (!deck || !Array.isArray(deck.questions) || deck.questions.length === 0) {
        return sendJson(res, 400, { error: 'Deck must contain at least 1 question.' });
      }
      const list = store.decks[teacher.id] || [];
      const existingIdx = list.findIndex((d) => d.id === deck.id);
      const oldUrls = existingIdx >= 0 ? collectDeckUrls(list[existingIdx]) : [];

      const processedQuestions = await offloadDeckImages(deck.questions, UPLOADS_DIR);
      const savedDeck = {
        id: deck.id || `deck-${Date.now()}`,
        title: String(deck.title || 'Untitled Lesson').trim(),
        updatedAt: Date.now(),
        questions: processedQuestions,
      };
      if (existingIdx >= 0) {
        list[existingIdx] = savedDeck;
      } else {
        list.unshift(savedDeck);
      }
      store.decks[teacher.id] = list;
      saveStore({
        action: 'SAVE_DECK',
        teacherId: teacher.id,
        teacherName: teacher.name,
        deckId: savedDeck.id,
        deckTitle: savedDeck.title,
      });
      cleanupOrphanedUrls(oldUrls).catch(() => {});
      const version = bumpTeacherSync(teacher.id, 'deck_updated', { deck: savedDeck });
      return sendJson(res, 200, { version, deck: savedDeck, decks: list });
    }

    // 6. Delete a Deck (and free its orphaned Cloudinary photos)
    if (pathname.startsWith('/api/decks/') && method === 'DELETE') {
      const teacher = getAuthTeacher(req);
      if (!teacher) return sendJson(res, 401, { error: 'Unauthorized' });
      const deckId = pathname.slice('/api/decks/'.length);
      const list = store.decks[teacher.id] || [];
      const targetDeck = list.find((d) => d.id === deckId);
      const removedUrls = collectDeckUrls(targetDeck);

      store.decks[teacher.id] = list.filter((d) => d.id !== deckId);
      saveStore({
        action: 'DELETE_DECK',
        teacherId: teacher.id,
        teacherName: teacher.name,
        deckId,
        deckTitle: targetDeck?.title || '',
      });
      cleanupOrphanedUrls(removedUrls).catch(() => {});
      bumpTeacherSync(teacher.id, 'deck_deleted', { deckId });
      return sendJson(res, 200, { decks: store.decks[teacher.id] });
    }

    // 7. Generate a UNIQUE single-use 6-digit unlock code
    if (pathname === '/api/unlock/generate' && method === 'POST') {
      const teacher = getAuthTeacher(req);
      if (!teacher) return sendJson(res, 401, { error: 'Unauthorized' });
      pruneExpiredCodes();
      const body = await readJsonBody(req);
      const decks = store.decks[teacher.id] || [];
      const deck = decks.find((d) => d.id === body.deckId) || decks[0];
      if (!deck) {
        return sendJson(res, 400, { error: 'Create or select a lesson deck first.' });
      }

      for (const [existingCode, entry] of pendingCodes.entries()) {
        if (entry.teacherId === teacher.id) {
          pendingCodes.delete(existingCode);
        }
      }

      let code = '';
      do {
        code = String(crypto.randomInt(100000, 1000000));
      } while (pendingCodes.has(code));

      const expiresAt = Date.now() + CODE_TTL_MS;
      pendingCodes.set(code, {
        teacherId: teacher.id,
        deckId: deck.id,
        expiresAt,
      });

      return sendJson(res, 200, {
        code,
        expiresAt,
        ttlSeconds: Math.round(CODE_TTL_MS / 1000),
        deckTitle: deck.title,
      });
    }

    // 8. Verify & BURN unique code on Smart Panel
    if (pathname === '/api/unlock/verify' && method === 'POST') {
      pruneExpiredCodes();
      const clientIp = req.socket.remoteAddress || 'local';
      const failState = failedAttempts.get(clientIp);
      if (failState && failState.blockedUntil > Date.now()) {
        const waitSec = Math.ceil((failState.blockedUntil - Date.now()) / 1000);
        return sendJson(res, 429, {
          error: `Too many wrong attempts. Wait ${waitSec}s before trying again.`,
        });
      }

      const body = await readJsonBody(req);
      const code = String(body.code || '').replace(/\D/g, '');
      const entry = pendingCodes.get(code);

      if (!entry || entry.expiresAt <= Date.now()) {
        const prevCount = failState ? failState.count : 0;
        const nextCount = prevCount + 1;
        failedAttempts.set(clientIp, {
          count: nextCount,
          blockedUntil: nextCount >= 5 ? Date.now() + 20_000 : 0,
        });
        if (entry) pendingCodes.delete(code);
        return sendJson(res, 401, {
          error: 'Invalid, expired, or already-used unlock code.',
        });
      }

      pendingCodes.delete(code);
      failedAttempts.delete(clientIp);

      const teacher = store.teachers.find((t) => t.id === entry.teacherId);
      const decks = store.decks[entry.teacherId] || [];
      const deck = decks.find((d) => d.id === entry.deckId) || decks[0];
      if (!teacher || !deck) {
        return sendJson(res, 404, { error: 'Teacher or lesson deck no longer exists.' });
      }

      const panelToken = crypto.randomBytes(24).toString('hex');
      activeTokens.set(panelToken, teacher.id);

      const initialRemote = {
        deckId: deck.id,
        deckTitle: deck.title,
        questionIndex: 0,
        totalQuestions: deck.questions.length,
        timerRunning: false,
        isChecked: false,
        panelUnlocked: true,
        commandSeq: teacherPanelState.get(teacher.id)?.commandSeq || 0,
        command: null,
        updatedAt: Date.now(),
      };
      teacherPanelState.set(teacher.id, initialRemote);
      const clients = sseClients.get(teacher.id);
      if (clients && clients.size > 0) {
        const msg = `event: panel_state\ndata: ${JSON.stringify({ remote: initialRemote })}\n\n`;
        for (const clientRes of clients) {
          try {
            clientRes.write(msg);
          } catch {
            clients.delete(clientRes);
          }
        }
      }

      pushStoreToGoogleSheet(store, {
        action: 'UNLOCK_PANEL',
        teacherId: teacher.id,
        teacherName: teacher.name,
        deckId: deck.id,
        deckTitle: deck.title,
      }).catch(() => {});

      return sendJson(res, 200, {
        panelToken,
        version: teacherSyncVersions.get(teacher.id) || Date.now(),
        teacher: publicTeacher(teacher),
        deck,
        remote: initialRemote,
        allDecks: decks.map((d) => ({ id: d.id, title: d.title, count: d.questions.length })),
      });
    }

    // Serve built static files in production
    if (fs.existsSync(DIST_DIR)) {
      let filePath = path.join(DIST_DIR, pathname === '/' ? 'index.html' : pathname);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(DIST_DIR, 'index.html');
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : 'Server error' });
  }
});

server.listen(PORT, '0.0.0.0', async () => {
  console.log(`ECX SmartPanel Auth & Sync Server listening on http://0.0.0.0:${PORT}`);
  const photoStatus = getPhotoStorageStatus();
  const sheetStatus = getSheetsSyncStatus();
  console.log(
    `[PhotoStorage] ${photoStatus.provider.toUpperCase()} (folder: ${photoStatus.folder})`
  );
  if (sheetStatus.configured) {
    console.log('[GoogleSheet] Restoring dedicated ECX database from Google Sheet...');
    const restored = await restoreStoreFromGoogleSheet(store);
    if (restored && Array.isArray(restored.teachers) && restored.teachers.length > 0) {
      store = restored;
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
      console.log(`[GoogleSheet] Restored ${store.teachers.length} teacher profiles.`);
    }
  } else {
    console.log('[GoogleSheet] Local mode (set ECX_GSHEET_WEBHOOK_URL to enable cloud sheet sync).');
  }
});

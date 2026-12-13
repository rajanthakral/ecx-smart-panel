import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  getPhotoStorageStatus,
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

const CODE_TTL_MS = 2 * 60 * 1000; // 2 minutes single-use lifetime

function hashPasscode(passcode) {
  return crypto.createHash('sha256').update(String(passcode)).digest('hex');
}

function createInitialStore() {
  return {
    teachers: [
      {
        id: 't-aarav',
        name: 'Aarav Sir',
        subject: 'Mathematics & Physics',
        passcodeHash: hashPasscode('1234'),
        accentColor: '#f59e0b',
        boardTheme: 'dark',
        defaultLayout: 'split',
        canvasBg: 'grid',
        greeting: 'Focus, Solve & Beat the Clock!',
      },
      {
        id: 't-priya',
        name: "Priya Ma'am",
        subject: 'Science & Chemistry',
        passcodeHash: hashPasscode('5678'),
        accentColor: '#10b981',
        boardTheme: 'light',
        defaultLayout: 'annotate',
        canvasBg: 'dots',
        greeting: 'Think Clearly — Every Step Counts!',
      },
    ],
    decks: {
      't-aarav': [
        {
          id: 'deck-aarav-1',
          title: 'Kinematics & Algebra Sprint',
          updatedAt: Date.now(),
          questions: [
            {
              id: 'q-a-1',
              title: 'Speed, Distance & Time',
              subject: 'Mathematics',
              prompt:
                'A train travels 120 km at a constant speed in 2 hours. If its speed increases by 20 km/h, how long will it take to travel 240 km?',
              correctAnswer: '3 hours',
              hint: 'First find original speed: 120 ÷ 2.',
              explanation: 'Original speed = 60 km/h. New speed = 80 km/h. Time = 240 ÷ 80 = 3 hours.',
              timerSeconds: 45,
              points: 10,
            },
            {
              id: 'q-a-2',
              title: 'Linear Equation Challenge',
              subject: 'Algebra',
              prompt: 'Solve step-by-step on the board:\n3(x − 4) + 2x = 23',
              correctAnswer: 'x = 7',
              hint: 'Expand 3(x − 4) first to 3x − 12.',
              explanation: '5x − 12 = 23 ⇒ 5x = 35 ⇒ x = 7.',
              timerSeconds: 60,
              points: 15,
            },
          ],
        },
      ],
      't-priya': [
        {
          id: 'deck-priya-1',
          title: 'Matter, Light & Reactions',
          updatedAt: Date.now(),
          questions: [
            {
              id: 'q-p-1',
              title: 'Latent Heat of Vaporization',
              subject: 'Science',
              prompt:
                'During boiling of pure water at 100°C, heat is continuously supplied yet the temperature stays at 100°C. Where does that energy go?',
              correctAnswer: 'Breaks intermolecular bonds to turn liquid water into steam',
              hint: 'Think about change of state vs kinetic energy.',
              explanation:
                'Supplied thermal energy is absorbed as latent heat to overcome intermolecular forces and convert liquid into vapor.',
              timerSeconds: 40,
              points: 10,
            },
            {
              id: 'q-p-2',
              title: 'Refraction of Light',
              subject: 'Optics',
              prompt:
                'When a ray of light enters glass from air, which wave property remains unchanged?',
              correctAnswer: 'Frequency',
              hint: 'Depends only on the source of light.',
              explanation: 'Frequency stays constant; speed and wavelength both decrease in glass.',
              timerSeconds: 30,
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
    if (!Array.isArray(parsed.teachers)) throw new Error('Invalid store');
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
  // Non-blocking background sync to dedicated ECX Google Sheet
  pushStoreToGoogleSheet(store, logEvent).catch(() => {});
}

// In-memory active sessions & single-use codes (never written to disk so codes don't persist past restart)
const activeTokens = new Map(); // token -> teacherId
const pendingCodes = new Map(); // code -> { teacherId, deckId, expiresAt }
const failedAttempts = new Map(); // ip -> { count, blockedUntil }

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

function getAuthTeacher(req) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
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
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const method = req.method || 'GET';

  // CORS for LAN convenience
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  if (method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  try {
    // 0. Health & Cloud Storage / Google Sheet Status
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

    // Serve local uploaded fallback photos from /uploads/*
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

    // 2. Teacher Login (from Mobile/Home Portal)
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
      });
    }

    // 3. Register new teacher profile
    if (pathname === '/api/teachers/register' && method === 'POST') {
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      const subject = String(body.subject || 'General').trim();
      const passcode = String(body.passcode || '').trim();
      if (!name || passcode.length < 4) {
        return sendJson(res, 400, {
          error: 'Name and at least a 4-digit/char passcode are required.',
        });
      }
      const id = `t-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${crypto.randomBytes(2).toString('hex')}`;
      const newTeacher = {
        id,
        name,
        subject,
        passcodeHash: hashPasscode(passcode),
        accentColor: body.accentColor || '#a855f7',
        boardTheme: body.boardTheme === 'light' ? 'light' : 'dark',
        defaultLayout: body.defaultLayout || 'split',
        canvasBg: body.canvasBg || 'grid',
        greeting: String(body.greeting || `Welcome to ${name}'s Class`).trim(),
      };
      store.teachers.push(newTeacher);
      store.decks[id] = [
        {
          id: `deck-${id}-1`,
          title: `${name}'s First Lesson`,
          updatedAt: Date.now(),
          questions: [
            {
              id: `q-init-${Date.now()}`,
              title: 'Warm-up Question',
              subject,
              prompt: 'Edit this question from your Mobile Portal or upload a PDF!',
              correctAnswer: '',
              hint: '',
              explanation: '',
              timerSeconds: 45,
              points: 10,
            },
          ],
        },
      ];
      saveStore();
      const token = crypto.randomBytes(24).toString('hex');
      activeTokens.set(token, id);
      return sendJson(res, 201, {
        token,
        teacher: publicTeacher(newTeacher),
        decks: store.decks[id],
      });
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
      return sendJson(res, 200, { teacher: publicTeacher(teacher) });
    }

    // 5. Save / Update a Deck for authenticated teacher
    if (pathname === '/api/decks/save' && method === 'POST') {
      const teacher = getAuthTeacher(req);
      if (!teacher) return sendJson(res, 401, { error: 'Unauthorized' });
      const body = await readJsonBody(req);
      const deck = body.deck;
      if (!deck || !Array.isArray(deck.questions) || deck.questions.length === 0) {
        return sendJson(res, 400, { error: 'Deck must contain at least 1 question.' });
      }
      const processedQuestions = await offloadDeckImages(deck.questions, UPLOADS_DIR);
      const list = store.decks[teacher.id] || [];
      const savedDeck = {
        id: deck.id || `deck-${Date.now()}`,
        title: String(deck.title || 'Untitled Lesson').trim(),
        updatedAt: Date.now(),
        questions: processedQuestions,
      };
      const existingIdx = list.findIndex((d) => d.id === savedDeck.id);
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
      return sendJson(res, 200, { deck: savedDeck, decks: list });
    }

    // 6. Delete a Deck
    if (pathname.startsWith('/api/decks/') && method === 'DELETE') {
      const teacher = getAuthTeacher(req);
      if (!teacher) return sendJson(res, 401, { error: 'Unauthorized' });
      const deckId = pathname.slice('/api/decks/'.length);
      const list = store.decks[teacher.id] || [];
      store.decks[teacher.id] = list.filter((d) => d.id !== deckId);
      saveStore();
      return sendJson(res, 200, { decks: store.decks[teacher.id] });
    }

    // 7. Generate a UNIQUE single-use 6-digit unlock code (from Teacher Mobile Website)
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

      // Remove any previous unused code by this same teacher so only the newest code is valid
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

    // 8. Verify & BURN unique code on the Coaching Smart Panel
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

      // Single-use: burn code immediately so students can NEVER reuse it!
      pendingCodes.delete(code);
      failedAttempts.delete(clientIp);

      const teacher = store.teachers.find((t) => t.id === entry.teacherId);
      const decks = store.decks[entry.teacherId] || [];
      const deck = decks.find((d) => d.id === entry.deckId) || decks[0];
      if (!teacher || !deck) {
        return sendJson(res, 404, { error: 'Teacher or lesson deck no longer exists.' });
      }

      // Issue a short-lived panel session token so teacher can also save edits back from the Smart Panel!
      const panelToken = crypto.randomBytes(24).toString('hex');
      activeTokens.set(panelToken, teacher.id);

      // Log unlock event to dedicated ECX Google Sheet
      pushStoreToGoogleSheet(store, {
        action: 'UNLOCK_PANEL',
        teacherId: teacher.id,
        teacherName: teacher.name,
        deckId: deck.id,
        deckTitle: deck.title,
      }).catch(() => {});

      return sendJson(res, 200, {
        panelToken,
        teacher: publicTeacher(teacher),
        deck,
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

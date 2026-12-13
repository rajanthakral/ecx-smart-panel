// Dedicated Google Sheet Sync & Restore for Empirical ConceptX (ECX) SmartPanel Studio
// Uses an isolated Spreadsheet / Apps Script Webhook (ECX_GSHEET_WEBHOOK_URL) so data never mixes with other projects.

const syncState = {
  configured: false,
  sheetId: null,
  lastSyncOk: null,
  lastSyncAt: null,
  lastSyncError: null,
  lastRestoreAt: null,
};

function getWebhookConfig() {
  const webhookUrl = (process.env.ECX_GSHEET_WEBHOOK_URL || '').trim();
  const secret = (process.env.ECX_GSHEET_SECRET || '').trim();
  const sheetId = (process.env.ECX_GOOGLE_SHEET_ID || '').trim() || null;
  return webhookUrl ? { webhookUrl, secret, sheetId } : null;
}

export function getSheetsSyncStatus() {
  const cfg = getWebhookConfig();
  return {
    ...syncState,
    configured: Boolean(cfg),
    sheetId: (cfg && cfg.sheetId) || syncState.sheetId,
  };
}

function safeCellString(val) {
  if (typeof val !== 'string') return val ?? '';
  // Guard against Google Sheets 50,000 char cell limit if an inline base64 image wasn't offloaded
  if (val.startsWith('data:image/') && val.length > 45000) {
    return '[inline-image-stored-on-server]';
  }
  return val;
}

let syncInFlight = false;
let pendingSyncPayload = null;

export async function pushStoreToGoogleSheet(store, logEvent = null) {
  const snapshot = JSON.parse(JSON.stringify(store));
  pendingSyncPayload = { store: snapshot, logEvent };
  if (syncInFlight) {
    return { queued: true };
  }
  syncInFlight = true;
  let lastResult = { ok: true };
  try {
    while (pendingSyncPayload) {
      const next = pendingSyncPayload;
      pendingSyncPayload = null;
      lastResult = await executePushStoreToGoogleSheet(next.store, next.logEvent);
    }
  } finally {
    syncInFlight = false;
  }
  return lastResult;
}

async function executePushStoreToGoogleSheet(store, logEvent = null) {
  const cfg = getWebhookConfig();
  if (!cfg) return { skipped: true, reason: 'ECX_GSHEET_WEBHOOK_URL not configured' };

  try {
    const teachersPayload = (store.teachers || []).map((t) => ({
      id: t.id,
      name: t.name,
      subject: t.subject,
      passcodeHash: t.passcodeHash,
      isAdmin: Boolean(t.isAdmin),
      accentColor: t.accentColor,
      boardTheme: t.boardTheme,
      defaultLayout: t.defaultLayout,
      canvasBg: t.canvasBg,
      greeting: t.greeting || '',
      updatedAt: new Date().toISOString(),
    }));

    const decksPayload = [];
    const questionsPayload = [];

    for (const [teacherId, deckList] of Object.entries(store.decks || {})) {
      for (const deck of deckList || []) {
        decksPayload.push({
          id: deck.id,
          teacherId,
          title: deck.title,
          updatedAt: deck.updatedAt || Date.now(),
        });
        (deck.questions || []).forEach((q, idx) => {
          questionsPayload.push({
            id: q.id,
            deckId: deck.id,
            teacherId,
            orderIndex: idx,
            title: q.title || '',
            subject: q.subject || '',
            prompt: q.prompt || '',
            imageDataUrl: safeCellString(q.imageDataUrl || ''),
            solutionImageDataUrl: safeCellString(q.solutionImageDataUrl || ''),
            correctAnswer: q.correctAnswer || '',
            hint: q.hint || '',
            explanation: q.explanation || '',
            timerSeconds: Number(q.timerSeconds) || 45,
            points: Number(q.points) || 10,
          });
        });
      }
    }

    const res = await fetch(cfg.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'sync_all',
        secret: cfg.secret,
        sheetId: cfg.sheetId,
        app: 'ECX_SMARTPANEL_STUDIO',
        teachers: teachersPayload,
        decks: decksPayload,
        questions: questionsPayload,
        logEvent,
      }),
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.ok === false) {
      throw new Error(json.error || `Sheet webhook HTTP ${res.status}`);
    }

    syncState.configured = true;
    syncState.sheetId = json.sheetId || cfg.sheetId;
    syncState.lastSyncOk = true;
    syncState.lastSyncAt = new Date().toISOString();
    syncState.lastSyncError = null;
    return { ok: true, sheetId: syncState.sheetId };
  } catch (err) {
    syncState.lastSyncOk = false;
    syncState.lastSyncError = err instanceof Error ? err.message : String(err);
    console.error('[ECX GoogleSheet] Sync error:', syncState.lastSyncError);
    return { ok: false, error: syncState.lastSyncError };
  }
}

export async function restoreStoreFromGoogleSheet(currentStore) {
  const cfg = getWebhookConfig();
  if (!cfg) return null;

  try {
    const url = new URL(cfg.webhookUrl);
    url.searchParams.set('action', 'fetch_all');
    if (cfg.secret) url.searchParams.set('secret', cfg.secret);
    if (cfg.sheetId) url.searchParams.set('sheetId', cfg.sheetId);

    const res = await fetch(url.toString(), { method: 'GET' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.ok === false) {
      throw new Error(json.error || `Sheet restore HTTP ${res.status}`);
    }

    syncState.configured = true;
    syncState.sheetId = json.sheetId || cfg.sheetId;
    syncState.lastRestoreAt = new Date().toISOString();

    if (!Array.isArray(json.teachers) || json.teachers.length === 0) {
      // Sheet is brand new / empty — seed it with our current store
      await pushStoreToGoogleSheet(currentStore);
      return null;
    }

    const teachers = json.teachers.map((t) => ({
      id: String(t.id),
      name: String(t.name),
      subject: String(t.subject || 'General'),
      passcodeHash: String(t.passcodeHash),
      isAdmin:
        t.isAdmin === true ||
        String(t.isAdmin).toLowerCase() === 'true' ||
        String(t.id) === 't-prateek',
      accentColor: String(t.accentColor || '#f59e0b'),
      boardTheme: t.boardTheme === 'light' ? 'light' : 'dark',
      defaultLayout: t.defaultLayout || 'split',
      canvasBg: t.canvasBg || 'grid',
      greeting: String(t.greeting || ''),
    }));

    const decksByTeacher = {};
    const questionsByDeck = new Map();

    for (const q of json.questions || []) {
      const list = questionsByDeck.get(q.deckId) || [];
      list.push({
        orderIndex: Number(q.orderIndex) || 0,
        question: {
          id: String(q.id),
          title: String(q.title || ''),
          subject: String(q.subject || ''),
          prompt: String(q.prompt || ''),
          imageDataUrl:
            q.imageDataUrl && q.imageDataUrl !== '[inline-image-stored-on-server]'
              ? String(q.imageDataUrl)
              : undefined,
          solutionImageDataUrl:
            q.solutionImageDataUrl && q.solutionImageDataUrl !== '[inline-image-stored-on-server]'
              ? String(q.solutionImageDataUrl)
              : undefined,
          correctAnswer: String(q.correctAnswer || ''),
          hint: String(q.hint || ''),
          explanation: String(q.explanation || ''),
          timerSeconds: Number(q.timerSeconds) || 45,
          points: Number(q.points) || 10,
        },
      });
      questionsByDeck.set(q.deckId, list);
    }

    for (const d of json.decks || []) {
      const tid = String(d.teacherId);
      if (!decksByTeacher[tid]) decksByTeacher[tid] = [];
      const qList = (questionsByDeck.get(d.id) || [])
        .sort((a, b) => a.orderIndex - b.orderIndex)
        .map((item) => item.question);
      decksByTeacher[tid].push({
        id: String(d.id),
        title: String(d.title || 'Lesson'),
        updatedAt: Number(d.updatedAt) || Date.now(),
        questions: qList,
      });
    }

    return { teachers, decks: decksByTeacher };
  } catch (err) {
    console.error('[ECX GoogleSheet] Restore error:', err instanceof Error ? err.message : err);
    return null;
  }
}

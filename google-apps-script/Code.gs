/**
 * Empirical ConceptX (ECX) SmartPanel Studio — Dedicated Google Apps Script Backend
 *
 * SETUP INSTRUCTIONS (Use your NEW Gmail — do NOT mix with any previous project's Gmail/Sheet!):
 * 1. Sign into your NEW Gmail account -> Open https://sheets.new to create a brand-new blank Google Sheet.
 * 2. Rename the spreadsheet to: "ECX SmartPanel Studio Database"
 * 3. Click Extensions -> Apps Script.
 * 4. Delete any existing code in Code.gs and paste ALL of this file.
 * 5. Optional: Set ECX_SECRET below (must match ECX_GSHEET_SECRET on your server/Render).
 * 6. Click Deploy -> New deployment -> Type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 7. Click Deploy, authorize once, and copy the Web App URL into ECX_GSHEET_WEBHOOK_URL!
 */

const ECX_SECRET = ''; // Optional shared secret matching ECX_GSHEET_SECRET

function getTargetSpreadsheet(optionalSheetId) {
  if (optionalSheetId) {
    return SpreadsheetApp.openById(optionalSheetId);
  }
  return SpreadsheetApp.getActiveSpreadsheet();
}

function getOrCreateSheet(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function writeTable(sheet, headers, rows) {
  sheet.clearContents();
  sheet.appendRow(headers);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  }
}

function readTable(sheet) {
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];
  const headers = data[0];
  const out = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (row.every((cell) => cell === '' || cell === null)) continue;
    const obj = {};
    for (let j = 0; j < headers.length; j++) {
      obj[headers[j]] = row[j];
    }
    out.push(obj);
  }
  return out;
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    if (ECX_SECRET && params.secret !== ECX_SECRET) {
      return jsonResponse({ ok: false, error: 'Unauthorized secret' });
    }
    const ss = getTargetSpreadsheet(params.sheetId);
    const tSheet = getOrCreateSheet(ss, 'ECX_Teachers', [
      'id', 'name', 'subject', 'passcodeHash', 'isAdmin', 'accentColor', 'boardTheme', 'defaultLayout', 'canvasBg', 'greeting', 'updatedAt'
    ]);
    const dSheet = getOrCreateSheet(ss, 'ECX_Decks', [
      'id', 'teacherId', 'title', 'updatedAt'
    ]);
    const qSheet = getOrCreateSheet(ss, 'ECX_Questions', [
      'id', 'deckId', 'teacherId', 'orderIndex', 'title', 'subject', 'prompt', 'imageDataUrl', 'solutionImageDataUrl', 'correctAnswer', 'hint', 'explanation', 'timerSeconds', 'points'
    ]);

    return jsonResponse({
      ok: true,
      sheetId: ss.getId(),
      teachers: readTable(tSheet),
      decks: readTable(dSheet),
      questions: readTable(qSheet),
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (ECX_SECRET && body.secret !== ECX_SECRET) {
      return jsonResponse({ ok: false, error: 'Unauthorized secret' });
    }
    if (body.app && body.app !== 'ECX_SMARTPANEL_STUDIO') {
      return jsonResponse({ ok: false, error: 'Wrong app identifier — isolated for ECX SmartPanel Studio only.' });
    }

    const ss = getTargetSpreadsheet(body.sheetId);

    const tHeaders = ['id', 'name', 'subject', 'passcodeHash', 'isAdmin', 'accentColor', 'boardTheme', 'defaultLayout', 'canvasBg', 'greeting', 'updatedAt'];
    const dHeaders = ['id', 'teacherId', 'title', 'updatedAt'];
    const qHeaders = ['id', 'deckId', 'teacherId', 'orderIndex', 'title', 'subject', 'prompt', 'imageDataUrl', 'solutionImageDataUrl', 'correctAnswer', 'hint', 'explanation', 'timerSeconds', 'points'];
    const lHeaders = ['timestamp', 'action', 'teacherId', 'teacherName', 'deckId', 'deckTitle'];

    const tSheet = getOrCreateSheet(ss, 'ECX_Teachers', tHeaders);
    const dSheet = getOrCreateSheet(ss, 'ECX_Decks', dHeaders);
    const qSheet = getOrCreateSheet(ss, 'ECX_Questions', qHeaders);
    const lSheet = getOrCreateSheet(ss, 'ECX_UnlockLogs', lHeaders);

    const tRows = (body.teachers || []).map((t) => [
      t.id || '', t.name || '', t.subject || '', t.passcodeHash || '', Boolean(t.isAdmin),
      t.accentColor || '#f59e0b', t.boardTheme || 'dark', t.defaultLayout || 'split',
      t.canvasBg || 'grid', t.greeting || '', t.updatedAt || new Date().toISOString()
    ]);
    writeTable(tSheet, tHeaders, tRows);

    const dRows = (body.decks || []).map((d) => [
      d.id || '', d.teacherId || '', d.title || '', d.updatedAt || Date.now()
    ]);
    writeTable(dSheet, dHeaders, dRows);

    const qRows = (body.questions || []).map((q) => [
      q.id || '', q.deckId || '', q.teacherId || '', q.orderIndex || 0,
      q.title || '', q.subject || '', q.prompt || '',
      q.imageDataUrl || '', q.solutionImageDataUrl || '',
      q.correctAnswer || '', q.hint || '', q.explanation || '',
      q.timerSeconds || 45, q.points || 10
    ]);
    writeTable(qSheet, qHeaders, qRows);

    if (body.logEvent) {
      const ev = body.logEvent;
      lSheet.appendRow([
        new Date().toISOString(),
        ev.action || '',
        ev.teacherId || '',
        ev.teacherName || '',
        ev.deckId || '',
        ev.deckTitle || '',
      ]);
    }

    return jsonResponse({ ok: true, sheetId: ss.getId() });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) });
  }
}

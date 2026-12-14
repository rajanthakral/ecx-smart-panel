import { jsPDF } from 'jspdf';
import { BoardTheme, CanvasBackground, Question } from '../types';
import {
  boardPageKey,
  renderBoardPageSnapshot,
  WhiteboardStore,
} from './whiteboardStore';

interface ExportNotesOptions {
  deckTitle: string;
  teacherName: string;
  questions: Question[];
  theme: BoardTheme;
  background: CanvasBackground;
  store: WhiteboardStore;
}

async function loadImageAsPngDataUrl(
  src: string
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  try {
    if (src.startsWith('data:image/')) {
      return await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ dataUrl: src, width: img.width, height: img.height });
        img.onerror = () => resolve(null);
        img.src = src;
      });
    }

    const res = await fetch(src, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    try {
      return await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.drawImage(img, 0, 0);
          resolve({
            dataUrl: canvas.toDataURL('image/png'),
            width: img.width,
            height: img.height,
          });
        };
        img.onerror = () => resolve(null);
        img.src = objUrl;
      });
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  } catch {
    return null;
  }
}

export async function exportClassNotesPdf({
  deckTitle,
  teacherName,
  questions,
  theme,
  background,
  store,
}: ExportNotesOptions): Promise<string> {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = 297;
  const pageH = 210;
  const margin = 12;

  for (let qIdx = 0; qIdx < questions.length; qIdx++) {
    const q = questions[qIdx];
    const totalPagesForQ = Math.max(1, store.pageCountMap[q.id] || 1);

    // Collect board snapshots for all pages of this question
    const boardSnapshots: Array<{ pageNum: number; dataUrl: string; hasInk: boolean }> = [];
    for (let p = 0; p < totalPagesForQ; p++) {
      const key = boardPageKey(q.id, p);
      const strokes = store.strokesMap[key] || [];
      boardSnapshots.push({
        pageNum: p + 1,
        dataUrl: renderBoardPageSnapshot(strokes, theme, background, 1120, 820),
        hasInk: strokes.length > 0,
      });
    }

    // Load question image if present
    const qImg = q.imageDataUrl ? await loadImageAsPngDataUrl(q.imageDataUrl) : null;

    if (qIdx > 0) doc.addPage();

    // Header band
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageW, 18, 'F');
    doc.setTextColor(245, 158, 11);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('EMPIRICAL CONCEPTX (ECX)', margin, 11.5);

    doc.setTextColor(226, 232, 240);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(
      `${deckTitle}  |  ${teacherName}  |  Question ${qIdx + 1} of ${questions.length}`,
      pageW - margin,
      11.5,
      { align: 'right' }
    );

    // Left column: Question Details
    const leftX = margin;
    const leftW = 126;
    let cursorY = 26;

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    const titleLines = doc.splitTextToSize(`Q${qIdx + 1}. ${q.title || 'Question'}`, leftW);
    doc.text(titleLines, leftX, cursorY);
    cursorY += titleLines.length * 6 + 2;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(`${q.subject || 'Class'}  •  ${q.points} pts  •  ${q.timerSeconds}s`, leftX, cursorY);
    cursorY += 6;

    if (q.prompt) {
      doc.setTextColor(30, 41, 59);
      doc.setFontSize(10.5);
      const promptLines = doc.splitTextToSize(q.prompt, leftW);
      const maxPromptLines = promptLines.slice(0, 10);
      doc.text(maxPromptLines, leftX, cursorY);
      cursorY += maxPromptLines.length * 5 + 3;
    }

    if (qImg) {
      const maxImgH = Math.max(45, pageH - cursorY - 38);
      const ratio = Math.min(leftW / qImg.width, maxImgH / qImg.height);
      const drawW = qImg.width * ratio;
      const drawH = qImg.height * ratio;
      doc.setDrawColor(203, 213, 225);
      doc.rect(leftX, cursorY, drawW, drawH);
      doc.addImage(qImg.dataUrl, 'PNG', leftX, cursorY, drawW, drawH);
      cursorY += drawH + 5;
    }

    // Answer + Explanation callout at bottom left
    const answerBoxY = Math.min(cursorY + 2, pageH - 34);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(245, 158, 11);
    doc.roundedRect(leftX, answerBoxY, leftW, pageH - margin - answerBoxY, 2, 2, 'FD');
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(`Answer: ${q.correctAnswer || 'Discussed in class'}`, leftX + 3, answerBoxY + 6);

    if (q.explanation) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      const expLines = doc.splitTextToSize(q.explanation, leftW - 6).slice(0, 3);
      doc.text(expLines, leftX + 3, answerBoxY + 12);
    }

    // Right column: Board Page 1
    const rightX = leftX + leftW + 8;
    const rightW = pageW - rightX - margin;
    const rightH = pageH - 26 - margin;
    doc.setDrawColor(203, 213, 225);
    doc.rect(rightX, 24, rightW, rightH);
    if (boardSnapshots[0]?.dataUrl) {
      doc.addImage(boardSnapshots[0].dataUrl, 'PNG', rightX, 24, rightW, rightH);
    }
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Board Page 1 / ${boardSnapshots.length}`,
      rightX + rightW - 3,
      24 + rightH - 3,
      { align: 'right' }
    );

    // Extra derivation pages for this question (Page 2, 3, ...) get full-width crisp sheets
    for (let b = 1; b < boardSnapshots.length; b++) {
      doc.addPage();
      doc.setFillColor(15, 23, 42);
      doc.rect(0, 0, pageW, 14, 'F');
      doc.setTextColor(245, 158, 11);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text(`ECX Class Notes — Q${qIdx + 1} (${q.title}) — Derivation Page ${b + 1}`, margin, 9.5);

      const fullW = pageW - margin * 2;
      const fullH = pageH - 20 - margin;
      doc.addImage(boardSnapshots[b].dataUrl, 'PNG', margin, 18, fullW, fullH);
    }
  }

  const safeSlug = (deckTitle || 'ECX-Lesson')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 40);
  const filename = `${safeSlug || 'ECX'}-Class-Notes.pdf`;
  doc.save(filename);
  return filename;
}

import * as pdfjsLib from 'pdfjs-dist';

export interface SlicedQuestion {
  id: string;
  title: string;
  dataUrl: string;
  column: 1 | 2;
  correctAnswer: string;
  timerSeconds: number;
}

interface TextRow {
  text: string;
  minX: number;
  maxX: number;
  y: number;
  height: number;
}

const QUESTION_START_RE =
  /^(?:(?:Q|Ques|Question|Ex|Example|Pr)\.?\s*\d+\s*[:.)]?|\(\s*\d{1,3}\s*\)|\d{1,3}\s*[.)])(?:\s|$)/i;

function isInkPixel(data: Uint8ClampedArray, idx: number): boolean {
  const a = data[idx + 3];
  if (a < 30) return false;
  return data[idx] < 238 || data[idx + 1] < 238 || data[idx + 2] < 238;
}

/**
 * Crops a rectangle from srcCanvas and trims excess outer white margins, keeping clean padding.
 */
export function cropAndTrimCanvas(
  srcCanvas: HTMLCanvasElement,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  pad = 14
): string | null {
  const sx = Math.max(0, Math.floor(rx));
  const sy = Math.max(0, Math.floor(ry));
  const sw = Math.min(srcCanvas.width - sx, Math.floor(rw));
  const sh = Math.min(srcCanvas.height - sy, Math.floor(rh));
  if (sw < 20 || sh < 20) return null;

  const sCtx = srcCanvas.getContext('2d');
  if (!sCtx) return null;
  const imgData = sCtx.getImageData(sx, sy, sw, sh);
  const { data } = imgData;

  let minX = sw;
  let minY = sh;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < sh; y++) {
    const rowOff = y * sw * 4;
    for (let x = 0; x < sw; x++) {
      if (isInkPixel(data, rowOff + x * 4)) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  const contentW = maxX - minX + 1;
  const contentH = maxY - minY + 1;
  if (contentW < 18 || contentH < 14) return null;

  const out = document.createElement('canvas');
  out.width = contentW + pad * 2;
  out.height = contentH + pad * 2;
  const oCtx = out.getContext('2d');
  if (!oCtx) return null;

  oCtx.fillStyle = '#FFFFFF';
  oCtx.fillRect(0, 0, out.width, out.height);
  oCtx.drawImage(
    srcCanvas,
    sx + minX,
    sy + minY,
    contentW,
    contentH,
    pad,
    pad,
    contentW,
    contentH
  );

  return out.toDataURL('image/png');
}

function findWhitespaceBandsInColumn(
  canvas: HTMLCanvasElement,
  colX: number,
  colW: number,
  minGapPx: number
): Array<{ yStart: number; yEnd: number }> {
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  const sx = Math.max(0, Math.floor(colX));
  const sw = Math.min(canvas.width - sx, Math.floor(colW));
  if (sw < 20) return [];

  const imgData = ctx.getImageData(sx, 0, sw, canvas.height);
  const { data } = imgData;

  const rowHasInk: boolean[] = new Array(canvas.height).fill(false);
  for (let y = 0; y < canvas.height; y++) {
    const rowOff = y * sw * 4;
    let inkCount = 0;
    for (let x = 0; x < sw; x += 2) {
      if (isInkPixel(data, rowOff + x * 4)) {
        inkCount++;
        if (inkCount >= 3) {
          rowHasInk[y] = true;
          break;
        }
      }
    }
  }

  // Merge tiny gaps < minGapPx
  const bands: Array<{ yStart: number; yEnd: number }> = [];
  let inBlock = false;
  let blockStart = 0;
  let blankRun = 0;
  let lastInkY = 0;

  for (let y = 0; y < canvas.height; y++) {
    if (rowHasInk[y]) {
      if (!inBlock) {
        inBlock = true;
        blockStart = y;
      }
      lastInkY = y;
      blankRun = 0;
    } else if (inBlock) {
      blankRun++;
      if (blankRun >= minGapPx) {
        if (lastInkY - blockStart >= 18) {
          bands.push({ yStart: blockStart, yEnd: lastInkY + 1 });
        }
        inBlock = false;
      }
    }
  }
  if (inBlock && lastInkY - blockStart >= 18) {
    bands.push({ yStart: blockStart, yEnd: lastInkY + 1 });
  }

  return bands;
}

export async function slicePageQuestions(options: {
  page: pdfjsLib.PDFPageProxy;
  canvas: HTMLCanvasElement;
  columns: 1 | 2;
  splitRatio: number;
  pageNumber: number;
  defaultTimer: number;
}): Promise<SlicedQuestion[]> {
  const { page, canvas, columns, splitRatio, pageNumber, defaultTimer } = options;
  const W = canvas.width;
  const H = canvas.height;

  // Build viewport matching the exact canvas pixel dimensions
  const baseVp = page.getViewport({ scale: 1 });
  const renderScale = W / baseVp.width;
  const viewport = page.getViewport({ scale: renderScale });

  const colRegions =
    columns === 2
      ? [
          { colIndex: 1 as const, x0: 0, x1: Math.floor(W * splitRatio) - 6 },
          { colIndex: 2 as const, x0: Math.floor(W * splitRatio) + 6, x1: W },
        ]
      : [{ colIndex: 1 as const, x0: 0, x1: W }];

  // Collect text rows mapped to canvas pixel coordinates
  let allRows: TextRow[] = [];
  try {
    const textContent = await page.getTextContent();
    const rawItems: Array<{ str: string; x: number; y: number; w: number; h: number }> = [];

    for (const item of textContent.items) {
      if (!('str' in item) || !item.str || !item.str.trim()) continue;
      const [vx, vy] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
      const fontH = Math.max(10, (item.height || Math.abs(item.transform[3]) || 12) * renderScale);
      const itemW = Math.max(4, (item.width || 8) * renderScale);
      rawItems.push({
        str: item.str,
        x: vx,
        y: vy,
        w: itemW,
        h: fontH,
      });
    }

    // Group per column later; for now store rawItems
    for (const reg of colRegions) {
      const colItems = rawItems
        .filter((it) => it.x + it.w * 0.3 >= reg.x0 && it.x <= reg.x1)
        .sort((a, b) => a.y - b.y || a.x - b.x);

      const colRows: TextRow[] = [];
      for (const it of colItems) {
        const last = colRows[colRows.length - 1];
        if (last && Math.abs(last.y - it.y) <= Math.max(8, it.h * 0.65)) {
          last.text += (it.x - last.maxX > 4 ? ' ' : '') + it.str;
          last.minX = Math.min(last.minX, it.x);
          last.maxX = Math.max(last.maxX, it.x + it.w);
          last.height = Math.max(last.height, it.h);
        } else {
          colRows.push({
            text: it.str.trim(),
            minX: it.x,
            maxX: it.x + it.w,
            y: it.y,
            height: it.h,
          });
        }
      }
      allRows = allRows.concat(colRows);
    }
  } catch {
    allRows = [];
  }

  const results: SlicedQuestion[] = [];
  let qCounter = 1;

  for (const reg of colRegions) {
    const colW = reg.x1 - reg.x0;
    const rowsInCol = allRows
      .filter((r) => r.minX >= reg.x0 - 4 && r.minX <= reg.x1)
      .sort((a, b) => a.y - b.y);

    // Find left margin baseline inside this column
    const minLeft =
      rowsInCol.length > 0 ? Math.min(...rowsInCol.map((r) => r.minX)) : reg.x0 + 10;

    const starts: Array<{ yTop: number; label: string }> = [];
    for (const row of rowsInCol) {
      const trimmed = row.text.trim();
      const nearColLeft = row.minX - minLeft <= colW * 0.22;
      if (nearColLeft && QUESTION_START_RE.test(trimmed)) {
        const yTop = Math.max(0, row.y - row.height * 1.15);
        // Avoid duplicate triggers on same line
        if (starts.length === 0 || yTop - starts[starts.length - 1].yTop > 26) {
          const match = trimmed.match(QUESTION_START_RE);
          starts.push({
            yTop,
            label: match ? match[0].trim() : `Q${qCounter}`,
          });
        }
      }
    }

    if (starts.length >= 1) {
      for (let i = 0; i < starts.length; i++) {
        const yStart = starts[i].yTop;
        const yEnd = i < starts.length - 1 ? starts[i + 1].yTop - 4 : H;
        const dataUrl = cropAndTrimCanvas(canvas, reg.x0, yStart, colW, yEnd - yStart, 16);
        if (dataUrl) {
          results.push({
            id: `slice-p${pageNumber}-c${reg.colIndex}-${i}-${Date.now()}`,
            title: `Page ${pageNumber} — ${starts[i].label.replace(/[.)]+$/, '')}`,
            dataUrl,
            column: reg.colIndex,
            correctAnswer: '',
            timerSeconds: defaultTimer,
          });
          qCounter++;
        }
      }
    } else {
      // Fallback for scanned/image-only book PDFs: whitespace band projection
      const minGap = Math.max(16, Math.round(H * 0.016));
      const bands = findWhitespaceBandsInColumn(canvas, reg.x0, colW, minGap).filter((b) => {
        const bh = b.yEnd - b.yStart;
        // Skip tiny page header/footer slivers at very top or bottom
        if (b.yEnd < H * 0.14 && bh < H * 0.06) return false;
        if (b.yStart > H * 0.92 && bh < H * 0.05) return false;
        return bh >= 24;
      });
      for (let i = 0; i < bands.length; i++) {
        const band = bands[i];
        const dataUrl = cropAndTrimCanvas(
          canvas,
          reg.x0,
          band.yStart,
          colW,
          band.yEnd - band.yStart,
          16
        );
        if (dataUrl) {
          results.push({
            id: `slice-scan-p${pageNumber}-c${reg.colIndex}-${i}-${Date.now()}`,
            title: `Page ${pageNumber} — Q${qCounter}`,
            dataUrl,
            column: reg.colIndex,
            correctAnswer: '',
            timerSeconds: defaultTimer,
          });
          qCounter++;
        }
      }
    }
  }

  return results;
}

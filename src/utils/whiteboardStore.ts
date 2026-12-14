import { BoardTheme, CanvasBackground } from '../types';

export type DrawTool =
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'line'
  | 'arrow'
  | 'rect'
  | 'circle'
  | 'axes'
  | 'laser';

export type ShapeTool = 'line' | 'arrow' | 'rect' | 'circle' | 'axes';

export interface Point {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

export interface Stroke {
  tool: Exclude<DrawTool, 'laser'>;
  color: string;
  size: number; // base px at 1000px reference width
  points: Point[];
}

export interface WhiteboardStore {
  strokesMap: Record<string, Stroke[]>;
  redoMap: Record<string, Stroke[]>;
  pageCountMap: Record<string, number>;
}

export function createWhiteboardStore(): WhiteboardStore {
  return {
    strokesMap: {},
    redoMap: {},
    pageCountMap: {},
  };
}

export function boardPageKey(questionId: string, pageIndex: number): string {
  return `${questionId}::p${pageIndex}`;
}

export function isShapeTool(tool: DrawTool): tool is ShapeTool {
  return (
    tool === 'line' ||
    tool === 'arrow' ||
    tool === 'rect' ||
    tool === 'circle' ||
    tool === 'axes'
  );
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  headLen: number
) {
  const angle = Math.atan2(toY - fromY, toX - fromX);
  ctx.beginPath();
  ctx.moveTo(toX, toY);
  ctx.lineTo(
    toX - headLen * Math.cos(angle - Math.PI / 6),
    toY - headLen * Math.sin(angle - Math.PI / 6)
  );
  ctx.moveTo(toX, toY);
  ctx.lineTo(
    toX - headLen * Math.cos(angle + Math.PI / 6),
    toY - headLen * Math.sin(angle + Math.PI / 6)
  );
  ctx.stroke();
}

export function renderStrokesToContext(
  ctx: CanvasRenderingContext2D,
  strokes: Stroke[],
  cssW: number,
  cssH: number
) {
  const scaleFactor = Math.max(0.6, cssW / 900);

  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (stroke.tool === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
      ctx.lineWidth = stroke.size * 3.4 * scaleFactor;
      ctx.globalAlpha = 1;
    } else if (stroke.tool === 'highlighter') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.size * 3.8 * scaleFactor;
      ctx.globalAlpha = 0.34;
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.size * scaleFactor;
      ctx.globalAlpha = 1;
    }

    const first = stroke.points[0];
    const last = stroke.points[stroke.points.length - 1];
    const x0 = first.x * cssW;
    const y0 = first.y * cssH;
    const x1 = last.x * cssW;
    const y1 = last.y * cssH;

    if (stroke.tool === 'line') {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    } else if (stroke.tool === 'arrow') {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      const dist = Math.hypot(x1 - x0, y1 - y0);
      if (dist > 6) {
        drawArrowHead(ctx, x0, y0, x1, y1, Math.min(28, Math.max(12, stroke.size * 2.6 * scaleFactor)));
      }
    } else if (stroke.tool === 'rect') {
      ctx.strokeRect(
        Math.min(x0, x1),
        Math.min(y0, y1),
        Math.abs(x1 - x0),
        Math.abs(y1 - y0)
      );
    } else if (stroke.tool === 'circle') {
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const rx = Math.max(1, Math.abs(x1 - x0) / 2);
      const ry = Math.max(1, Math.abs(y1 - y0) / 2);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (stroke.tool === 'axes') {
      const minX = Math.min(x0, x1);
      const maxX = Math.max(x0, x1);
      const minY = Math.min(y0, y1);
      const maxY = Math.max(y0, y1);
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const head = Math.max(10, stroke.size * 2 * scaleFactor);

      // X axis
      ctx.beginPath();
      ctx.moveTo(minX, cy);
      ctx.lineTo(maxX, cy);
      ctx.stroke();
      if (maxX - minX > 18) {
        drawArrowHead(ctx, minX, cy, maxX, cy, head);
      }

      // Y axis
      ctx.beginPath();
      ctx.moveTo(cx, maxY);
      ctx.lineTo(cx, minY);
      ctx.stroke();
      if (maxY - minY > 18) {
        drawArrowHead(ctx, cx, maxY, cx, minY, head);
      }

      // Subtle labels X / Y
      ctx.fillStyle = stroke.color;
      ctx.font = `bold ${Math.round(13 * scaleFactor)}px sans-serif`;
      if (maxX - minX > 36) ctx.fillText('X', maxX - 10 * scaleFactor, cy - 8 * scaleFactor);
      if (maxY - minY > 36) ctx.fillText('Y', cx + 8 * scaleFactor, minY + 14 * scaleFactor);
    } else {
      // Freehand pen / highlighter / eraser
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      if (stroke.points.length === 1) {
        ctx.lineTo(x0 + 0.01, y0 + 0.01);
      } else {
        for (let i = 1; i < stroke.points.length - 1; i++) {
          const curr = stroke.points[i];
          const next = stroke.points[i + 1];
          const mx = ((curr.x + next.x) / 2) * cssW;
          const my = ((curr.y + next.y) / 2) * cssH;
          ctx.quadraticCurveTo(curr.x * cssW, curr.y * cssH, mx, my);
        }
        ctx.lineTo(x1, y1);
      }
      ctx.stroke();
    }

    ctx.restore();
  }
}

export function paintBoardBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  theme: BoardTheme,
  background: CanvasBackground
) {
  ctx.fillStyle = theme === 'dark' ? '#0B1120' : '#FFFFFF';
  ctx.fillRect(0, 0, w, h);

  if (background === 'blank') return;

  ctx.save();
  const lineCol = theme === 'dark' ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.08)';
  const dotCol = theme === 'dark' ? 'rgba(148, 163, 184, 0.28)' : 'rgba(15, 23, 42, 0.22)';
  const step = 34;

  if (background === 'grid') {
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = step; x < w; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = step; y < h; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
  } else if (background === 'ruled') {
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = step; y < h; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
  } else if (background === 'dots') {
    ctx.fillStyle = dotCol;
    for (let x = step; x < w; x += step) {
      for (let y = step; y < h; y += step) {
        ctx.beginPath();
        ctx.arc(x, y, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

export function renderBoardPageSnapshot(
  strokes: Stroke[],
  theme: BoardTheme,
  background: CanvasBackground,
  width = 1200,
  height = 840
): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  paintBoardBackground(ctx, width, height, theme, background);

  // Draw ink onto transparent layer first so eraser destination-out does not punch holes into background
  const ink = document.createElement('canvas');
  ink.width = width;
  ink.height = height;
  const inkCtx = ink.getContext('2d');
  if (inkCtx) {
    renderStrokesToContext(inkCtx, strokes, width, height);
    ctx.drawImage(ink, 0, 0);
  }

  return canvas.toDataURL('image/png');
}

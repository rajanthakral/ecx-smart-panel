import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Pen,
  Highlighter,
  Eraser,
  Undo2,
  Redo2,
  Trash2,
  Download,
  Grid3X3,
  CircleDot,
  AlignJustify,
  Square,
} from 'lucide-react';
import { BoardTheme, CanvasBackground } from '../types';

type DrawTool = 'pen' | 'highlighter' | 'eraser';

interface Point {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

interface Stroke {
  tool: DrawTool;
  color: string;
  size: number; // base px at 1000px reference width
  points: Point[];
}

interface WhiteboardCanvasProps {
  questionId: string;
  theme: BoardTheme;
  background: CanvasBackground;
  onChangeBackground: (bg: CanvasBackground) => void;
  transparent?: boolean;
  locked?: boolean;
  clearSignal: number;
}

const DARK_COLORS = [
  { name: 'Chalk White', value: '#F8FAFC' },
  { name: 'Electric Cyan', value: '#38BDF8' },
  { name: 'Solar Yellow', value: '#FACC15' },
  { name: 'Mint Green', value: '#34D399' },
  { name: 'Coral Red', value: '#FB7185' },
  { name: 'Soft Violet', value: '#C084FC' },
];

const LIGHT_COLORS = [
  { name: 'Ink Black', value: '#0F172A' },
  { name: 'Royal Blue', value: '#2563EB' },
  { name: 'Crimson Red', value: '#DC2626' },
  { name: 'Forest Green', value: '#059669' },
  { name: 'Amber Orange', value: '#D97706' },
  { name: 'Purple', value: '#7C3AED' },
];

const SIZES = [
  { label: 'Fine', value: 3 },
  { label: 'Medium', value: 6 },
  { label: 'Bold', value: 12 },
];

export const WhiteboardCanvas: React.FC<WhiteboardCanvasProps> = ({
  questionId,
  theme,
  background,
  onChangeBackground,
  transparent = false,
  locked = false,
  clearSignal,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [tool, setTool] = useState<DrawTool>('pen');
  const [color, setColor] = useState<string>(theme === 'dark' ? '#F8FAFC' : '#0F172A');
  const [size, setSize] = useState<number>(6);

  // Per-question stroke storage so switching questions preserves or isolates boards cleanly
  const strokesMapRef = useRef<Record<string, Stroke[]>>({});
  const redoMapRef = useRef<Record<string, Stroke[]>>({});
  const activeStrokeRef = useRef<Stroke | null>(null);
  const isDrawingRef = useRef(false);
  const [, setVersion] = useState(0);

  const palette = theme === 'dark' ? DARK_COLORS : LIGHT_COLORS;

  // Adjust default pen color when theme flips if user was on the default ink/chalk
  useEffect(() => {
    setColor((prev) => {
      if (theme === 'dark' && prev === '#0F172A') return '#F8FAFC';
      if (theme === 'light' && prev === '#F8FAFC') return '#0F172A';
      return prev;
    });
  }, [theme]);

  const getStrokes = useCallback((): Stroke[] => {
    return strokesMapRef.current[questionId] || [];
  }, [questionId]);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.width / dpr;
    const cssH = canvas.height / dpr;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const allStrokes = [...(strokesMapRef.current[questionId] || [])];
    if (activeStrokeRef.current) {
      allStrokes.push(activeStrokeRef.current);
    }

    const scaleFactor = Math.max(0.6, cssW / 900);

    for (const stroke of allStrokes) {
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

      ctx.beginPath();
      const first = stroke.points[0];
      const fx = first.x * cssW;
      const fy = first.y * cssH;
      ctx.moveTo(fx, fy);

      if (stroke.points.length === 1) {
        ctx.lineTo(fx + 0.01, fy + 0.01);
      } else {
        for (let i = 1; i < stroke.points.length - 1; i++) {
          const curr = stroke.points[i];
          const next = stroke.points[i + 1];
          const mx = ((curr.x + next.x) / 2) * cssW;
          const my = ((curr.y + next.y) / 2) * cssH;
          ctx.quadraticCurveTo(curr.x * cssW, curr.y * cssH, mx, my);
        }
        const last = stroke.points[stroke.points.length - 1];
        ctx.lineTo(last.x * cssW, last.y * cssH);
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }, [questionId]);

  // Clear board when parent increments clearSignal
  const lastClearRef = useRef(clearSignal);
  useEffect(() => {
    if (clearSignal !== lastClearRef.current) {
      lastClearRef.current = clearSignal;
      strokesMapRef.current[questionId] = [];
      redoMapRef.current[questionId] = [];
      activeStrokeRef.current = null;
      redraw();
      setVersion((v) => v + 1);
    }
  }, [clearSignal, questionId, redraw]);

  // Resize observer to keep canvas crisp on high-DPI smart panels
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.floor(rect.width * dpr);
      canvas.height = Math.floor(rect.height * dpr);
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      redraw();
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, [redraw]);

  useEffect(() => {
    redraw();
  }, [questionId, redraw]);

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (locked) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    const pt = getNormalizedPoint(e);
    activeStrokeRef.current = {
      tool,
      color,
      size,
      points: [pt],
    };
    redraw();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !activeStrokeRef.current || locked) return;
    const pt = getNormalizedPoint(e);
    const pts = activeStrokeRef.current.points;
    const last = pts[pts.length - 1];
    // Thin out micro-jitter points
    if (Math.hypot(pt.x - last.x, pt.y - last.y) > 0.0012) {
      pts.push(pt);
      redraw();
    }
  };

  const finishStroke = () => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    isDrawingRef.current = false;
    const existing = strokesMapRef.current[questionId] || [];
    strokesMapRef.current[questionId] = [...existing, activeStrokeRef.current];
    redoMapRef.current[questionId] = [];
    activeStrokeRef.current = null;
    redraw();
    setVersion((v) => v + 1);
  };

  const handleUndo = () => {
    const existing = strokesMapRef.current[questionId] || [];
    if (existing.length === 0) return;
    const popped = existing[existing.length - 1];
    strokesMapRef.current[questionId] = existing.slice(0, -1);
    redoMapRef.current[questionId] = [...(redoMapRef.current[questionId] || []), popped];
    redraw();
    setVersion((v) => v + 1);
  };

  const handleRedo = () => {
    const redoStack = redoMapRef.current[questionId] || [];
    if (redoStack.length === 0) return;
    const restored = redoStack[redoStack.length - 1];
    redoMapRef.current[questionId] = redoStack.slice(0, -1);
    strokesMapRef.current[questionId] = [...(strokesMapRef.current[questionId] || []), restored];
    redraw();
    setVersion((v) => v + 1);
  };

  const handleClear = () => {
    strokesMapRef.current[questionId] = [];
    redoMapRef.current[questionId] = [];
    activeStrokeRef.current = null;
    redraw();
    setVersion((v) => v + 1);
  };

  const handleDownloadSnapshot = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const temp = document.createElement('canvas');
    temp.width = canvas.width;
    temp.height = canvas.height;
    const tCtx = temp.getContext('2d');
    if (!tCtx) return;
    tCtx.fillStyle = theme === 'dark' ? '#0B1120' : '#FFFFFF';
    tCtx.fillRect(0, 0, temp.width, temp.height);
    tCtx.drawImage(canvas, 0, 0);
    const link = document.createElement('a');
    link.download = `board-${questionId}.png`;
    link.href = temp.toDataURL('image/png');
    link.click();
  };

  const canUndo = getStrokes().length > 0;
  const canRedo = (redoMapRef.current[questionId] || []).length > 0;

  return (
    <div
      className={`wb-shell ${transparent ? 'wb-transparent' : ''} wb-theme-${theme}`}
    >
      {/* Floating / Top Smart-Panel Ink Toolbar */}
      <div className="wb-toolbar">
        <div className="wb-tool-group">
          <button
            type="button"
            className={`wb-btn ${tool === 'pen' ? 'active' : ''}`}
            onClick={() => setTool('pen')}
            title="Pen"
          >
            <Pen size={17} />
            <span className="wb-hide-sm">Pen</span>
          </button>
          <button
            type="button"
            className={`wb-btn ${tool === 'highlighter' ? 'active' : ''}`}
            onClick={() => setTool('highlighter')}
            title="Highlighter"
          >
            <Highlighter size={17} />
            <span className="wb-hide-sm">Highlight</span>
          </button>
          <button
            type="button"
            className={`wb-btn ${tool === 'eraser' ? 'active' : ''}`}
            onClick={() => setTool('eraser')}
            title="Eraser"
          >
            <Eraser size={17} />
            <span className="wb-hide-sm">Eraser</span>
          </button>
        </div>

        <div className="wb-divider" />

        {/* Color Swatches */}
        <div className="wb-tool-group">
          {palette.map((c) => (
            <button
              key={c.value}
              type="button"
              className={`wb-swatch ${color === c.value && tool !== 'eraser' ? 'active' : ''}`}
              style={{ backgroundColor: c.value }}
              title={c.name}
              onClick={() => {
                setColor(c.value);
                if (tool === 'eraser') setTool('pen');
              }}
            />
          ))}
        </div>

        <div className="wb-divider" />

        {/* Stroke Sizes */}
        <div className="wb-tool-group">
          {SIZES.map((s) => (
            <button
              key={s.label}
              type="button"
              className={`wb-btn wb-size-btn ${size === s.value ? 'active' : ''}`}
              onClick={() => setSize(s.value)}
              title={`${s.label} stroke`}
            >
              <span
                className="wb-dot"
                style={{
                  width: Math.max(5, s.value + 3),
                  height: Math.max(5, s.value + 3),
                }}
              />
            </button>
          ))}
        </div>

        <div className="wb-divider" />

        {/* Canvas Pattern (hidden in transparent overlay mode) */}
        {!transparent && (
          <>
            <div className="wb-tool-group">
              <button
                type="button"
                className={`wb-btn ${background === 'blank' ? 'active' : ''}`}
                onClick={() => onChangeBackground('blank')}
                title="Blank Board"
              >
                <Square size={15} />
              </button>
              <button
                type="button"
                className={`wb-btn ${background === 'grid' ? 'active' : ''}`}
                onClick={() => onChangeBackground('grid')}
                title="Math Grid"
              >
                <Grid3X3 size={15} />
              </button>
              <button
                type="button"
                className={`wb-btn ${background === 'dots' ? 'active' : ''}`}
                onClick={() => onChangeBackground('dots')}
                title="Dot Grid"
              >
                <CircleDot size={15} />
              </button>
              <button
                type="button"
                className={`wb-btn ${background === 'ruled' ? 'active' : ''}`}
                onClick={() => onChangeBackground('ruled')}
                title="Ruled Lines"
              >
                <AlignJustify size={15} />
              </button>
            </div>
            <div className="wb-divider" />
          </>
        )}

        {/* Undo / Redo / Clear / Save */}
        <div className="wb-tool-group">
          <button
            type="button"
            className="wb-btn"
            onClick={handleUndo}
            disabled={!canUndo}
            title="Undo"
          >
            <Undo2 size={17} />
          </button>
          <button
            type="button"
            className="wb-btn"
            onClick={handleRedo}
            disabled={!canRedo}
            title="Redo"
          >
            <Redo2 size={17} />
          </button>
          <button
            type="button"
            className="wb-btn wb-btn-danger"
            onClick={handleClear}
            title="Clear Board"
          >
            <Trash2 size={17} />
            <span className="wb-hide-sm">Clear</span>
          </button>
          {!transparent && (
            <button
              type="button"
              className="wb-btn"
              onClick={handleDownloadSnapshot}
              title="Save Board Snapshot as PNG"
            >
              <Download size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Drawing Surface */}
      <div
        ref={containerRef}
        className={`wb-surface ${!transparent ? `wb-bg-${background}` : ''}`}
      >
        {!transparent && getStrokes().length === 0 && (
          <div className="wb-watermark">
            <span>Write, sketch, or work out steps here</span>
          </div>
        )}
        <canvas
          ref={canvasRef}
          className={`wb-canvas ${locked ? 'wb-locked' : ''}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
        />
      </div>
    </div>
  );
};

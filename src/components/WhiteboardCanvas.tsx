import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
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
  Minus,
  ArrowUpRight,
  Circle,
  Crosshair,
  ChevronLeft,
  ChevronRight,
  Plus,
  Sparkles,
} from 'lucide-react';
import { BoardTheme, CanvasBackground } from '../types';
import {
  boardPageKey,
  createWhiteboardStore,
  DrawTool,
  isShapeTool,
  Point,
  renderBoardPageSnapshot,
  renderStrokesToContext,
  Stroke,
  WhiteboardStore,
} from '../utils/whiteboardStore';

interface WhiteboardCanvasProps {
  questionId: string;
  theme: BoardTheme;
  background: CanvasBackground;
  onChangeBackground: (bg: CanvasBackground) => void;
  transparent?: boolean;
  locked?: boolean;
  clearSignal: number;
  boardStore?: WhiteboardStore;
}

interface LaserPoint {
  x: number;
  y: number;
  t: number;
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

const LASER_TTL_MS = 1350;

export const WhiteboardCanvas: React.FC<WhiteboardCanvasProps> = ({
  questionId,
  theme,
  background,
  onChangeBackground,
  transparent = false,
  locked = false,
  clearSignal,
  boardStore,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const laserCanvasRef = useRef<HTMLCanvasElement>(null);

  const fallbackStore = useMemo(() => createWhiteboardStore(), []);
  const store = boardStore || fallbackStore;

  const [tool, setTool] = useState<DrawTool>('pen');
  const [color, setColor] = useState<string>(theme === 'dark' ? '#F8FAFC' : '#0F172A');
  const [size, setSize] = useState<number>(6);
  const [currentPage, setCurrentPage] = useState<number>(0);

  const activeStrokeRef = useRef<Stroke | null>(null);
  const isDrawingRef = useRef(false);
  const isLaserDownRef = useRef(false);
  const laserPointsRef = useRef<LaserPoint[]>([]);
  const laserRafRef = useRef<number | null>(null);
  const [, setVersion] = useState(0);

  const palette = theme === 'dark' ? DARK_COLORS : LIGHT_COLORS;
  const pageCount = Math.max(1, store.pageCountMap[questionId] || 1);
  const safePage = Math.min(currentPage, pageCount - 1);
  const pageKey = boardPageKey(questionId, safePage);

  // Reset to page 0 when question changes
  useEffect(() => {
    setCurrentPage(0);
    activeStrokeRef.current = null;
    isDrawingRef.current = false;
  }, [questionId]);

  // Adjust default pen color when theme flips if user was on the default ink/chalk
  useEffect(() => {
    setColor((prev) => {
      if (theme === 'dark' && prev === '#0F172A') return '#F8FAFC';
      if (theme === 'light' && prev === '#F8FAFC') return '#0F172A';
      return prev;
    });
  }, [theme]);

  const getStrokes = useCallback((): Stroke[] => {
    return store.strokesMap[pageKey] || [];
  }, [store, pageKey]);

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

    const allStrokes = [...(store.strokesMap[pageKey] || [])];
    if (activeStrokeRef.current) {
      allStrokes.push(activeStrokeRef.current);
    }

    renderStrokesToContext(ctx, allStrokes, cssW, cssH);
    ctx.restore();
  }, [store, pageKey]);

  const renderLaserLoop = useCallback(() => {
    const canvas = laserCanvasRef.current;
    if (!canvas) {
      laserRafRef.current = null;
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      laserRafRef.current = null;
      return;
    }

    const now = performance.now();
    laserPointsRef.current = laserPointsRef.current.filter((p) => now - p.t < LASER_TTL_MS);

    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.width / dpr;
    const cssH = canvas.height / dpr;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const pts = laserPointsRef.current;
    if (pts.length > 0) {
      for (let i = 1; i < pts.length; i++) {
        const p0 = pts[i - 1];
        const p1 = pts[i];
        // Break segments if teacher lifted finger/mouse cleanly (>140ms gap)
        if (p1.t - p0.t > 140) continue;
        const alpha = Math.max(0, 1 - (now - p1.t) / LASER_TTL_MS);

        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = `rgba(244, 63, 94, ${alpha * 0.45})`;
        ctx.lineWidth = 12;
        ctx.beginPath();
        ctx.moveTo(p0.x * cssW, p0.y * cssH);
        ctx.lineTo(p1.x * cssW, p1.y * cssH);
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 237, 213, ${alpha * 0.95})`;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(p0.x * cssW, p0.y * cssH);
        ctx.lineTo(p1.x * cssW, p1.y * cssH);
        ctx.stroke();
        ctx.restore();
      }

      const tip = pts[pts.length - 1];
      const tipAlpha = Math.max(0, 1 - (now - tip.t) / LASER_TTL_MS);
      const tx = tip.x * cssW;
      const ty = tip.y * cssH;
      ctx.save();
      const grad = ctx.createRadialGradient(tx, ty, 1, tx, ty, 16);
      grad.addColorStop(0, `rgba(255, 255, 255, ${tipAlpha})`);
      grad.addColorStop(0.35, `rgba(244, 63, 94, ${tipAlpha * 0.85})`);
      grad.addColorStop(1, 'rgba(244, 63, 94, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(tx, ty, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();

    if (laserPointsRef.current.length > 0) {
      laserRafRef.current = requestAnimationFrame(renderLaserLoop);
    } else {
      laserRafRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (laserRafRef.current !== null) {
        cancelAnimationFrame(laserRafRef.current);
      }
    };
  }, []);

  // Clear current page when parent increments clearSignal
  const lastClearRef = useRef(clearSignal);
  useEffect(() => {
    if (clearSignal !== lastClearRef.current) {
      lastClearRef.current = clearSignal;
      store.strokesMap[pageKey] = [];
      store.redoMap[pageKey] = [];
      activeStrokeRef.current = null;
      redraw();
      setVersion((v) => v + 1);
    }
  }, [clearSignal, store, pageKey, redraw]);

  // Resize observer to keep canvas + laser overlay crisp on high-DPI smart panels
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const laserCanvas = laserCanvasRef.current;
    if (!container || !canvas) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const dpr = window.devicePixelRatio || 1;
      for (const c of [canvas, laserCanvas]) {
        if (!c) continue;
        c.width = Math.floor(rect.width * dpr);
        c.height = Math.floor(rect.height * dpr);
        c.style.width = `${rect.width}px`;
        c.style.height = `${rect.height}px`;
      }
      redraw();
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, [redraw]);

  useEffect(() => {
    redraw();
  }, [pageKey, redraw]);

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const pushLaserPoint = (pt: Point) => {
    laserPointsRef.current.push({ x: pt.x, y: pt.y, t: performance.now() });
    if (laserRafRef.current === null) {
      laserRafRef.current = requestAnimationFrame(renderLaserLoop);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (locked && tool !== 'laser') return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getNormalizedPoint(e);

    if (tool === 'laser') {
      isLaserDownRef.current = true;
      pushLaserPoint(pt);
      return;
    }

    isDrawingRef.current = true;
    activeStrokeRef.current = {
      tool,
      color,
      size,
      points: isShapeTool(tool) ? [pt, pt] : [pt],
    };
    redraw();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getNormalizedPoint(e);

    if (tool === 'laser') {
      if (isLaserDownRef.current || e.pointerType === 'mouse') {
        pushLaserPoint(pt);
      }
      return;
    }

    if (!isDrawingRef.current || !activeStrokeRef.current || locked) return;
    const pts = activeStrokeRef.current.points;
    if (isShapeTool(activeStrokeRef.current.tool)) {
      pts[1] = pt;
      redraw();
      return;
    }
    const last = pts[pts.length - 1];
    if (Math.hypot(pt.x - last.x, pt.y - last.y) > 0.0012) {
      pts.push(pt);
      redraw();
    }
  };

  const finishStroke = () => {
    if (tool === 'laser') {
      isLaserDownRef.current = false;
      return;
    }
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    isDrawingRef.current = false;
    const existing = store.strokesMap[pageKey] || [];
    store.strokesMap[pageKey] = [...existing, activeStrokeRef.current];
    store.redoMap[pageKey] = [];
    activeStrokeRef.current = null;
    redraw();
    setVersion((v) => v + 1);
  };

  const handleUndo = () => {
    const existing = store.strokesMap[pageKey] || [];
    if (existing.length === 0) return;
    const popped = existing[existing.length - 1];
    store.strokesMap[pageKey] = existing.slice(0, -1);
    store.redoMap[pageKey] = [...(store.redoMap[pageKey] || []), popped];
    redraw();
    setVersion((v) => v + 1);
  };

  const handleRedo = () => {
    const redoStack = store.redoMap[pageKey] || [];
    if (redoStack.length === 0) return;
    const restored = redoStack[redoStack.length - 1];
    store.redoMap[pageKey] = redoStack.slice(0, -1);
    store.strokesMap[pageKey] = [...(store.strokesMap[pageKey] || []), restored];
    redraw();
    setVersion((v) => v + 1);
  };

  const handleClear = () => {
    store.strokesMap[pageKey] = [];
    store.redoMap[pageKey] = [];
    activeStrokeRef.current = null;
    redraw();
    setVersion((v) => v + 1);
  };

  const handleAddBoardPage = () => {
    const nextCount = pageCount + 1;
    store.pageCountMap[questionId] = nextCount;
    setCurrentPage(nextCount - 1);
    setVersion((v) => v + 1);
  };

  const handleDownloadSnapshot = () => {
    const dataUrl = renderBoardPageSnapshot(
      store.strokesMap[pageKey] || [],
      theme,
      background,
      1400,
      980
    );
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.download = `board-${questionId}-p${safePage + 1}.png`;
    link.href = dataUrl;
    link.click();
  };

  const canUndo = getStrokes().length > 0;
  const canRedo = (store.redoMap[pageKey] || []).length > 0;

  return (
    <div className={`wb-shell ${transparent ? 'wb-transparent' : ''} wb-theme-${theme}`}>
      {/* Smart-Panel Ink, Shapes, Laser & Multi-Page Toolbar */}
      <div className="wb-toolbar">
        <div className="wb-tool-group">
          <button
            type="button"
            className={`wb-btn ${tool === 'pen' ? 'active' : ''}`}
            onClick={() => setTool('pen')}
            title="Freehand Pen"
          >
            <Pen size={16} />
            <span className="wb-hide-sm">Pen</span>
          </button>
          <button
            type="button"
            className={`wb-btn ${tool === 'highlighter' ? 'active' : ''}`}
            onClick={() => setTool('highlighter')}
            title="Highlighter"
          >
            <Highlighter size={16} />
          </button>
          <button
            type="button"
            className={`wb-btn ${tool === 'eraser' ? 'active' : ''}`}
            onClick={() => setTool('eraser')}
            title="Eraser"
          >
            <Eraser size={16} />
          </button>
          <button
            type="button"
            className={`wb-btn wb-laser-btn ${tool === 'laser' ? 'active' : ''}`}
            onClick={() => setTool('laser')}
            title="Fade-Out Laser Pointer (points without leaving marks)"
          >
            <Sparkles size={16} />
            <span className="wb-hide-sm">Laser</span>
          </button>
        </div>

        <div className="wb-divider" />

        {/* Physics / Geometry Shapes */}
        <div className="wb-tool-group" title="Diagram Shapes & Coordinate Axes">
          <button
            type="button"
            className={`wb-btn ${tool === 'line' ? 'active' : ''}`}
            onClick={() => setTool('line')}
            title="Straight Line"
          >
            <Minus size={16} />
          </button>
          <button
            type="button"
            className={`wb-btn ${tool === 'arrow' ? 'active' : ''}`}
            onClick={() => setTool('arrow')}
            title="Vector / Ray Arrow"
          >
            <ArrowUpRight size={16} />
          </button>
          <button
            type="button"
            className={`wb-btn ${tool === 'rect' ? 'active' : ''}`}
            onClick={() => setTool('rect')}
            title="Rectangle"
          >
            <Square size={15} />
          </button>
          <button
            type="button"
            className={`wb-btn ${tool === 'circle' ? 'active' : ''}`}
            onClick={() => setTool('circle')}
            title="Circle / Ellipse"
          >
            <Circle size={15} />
          </button>
          <button
            type="button"
            className={`wb-btn ${tool === 'axes' ? 'active' : ''}`}
            onClick={() => setTool('axes')}
            title="X-Y Coordinate Axes"
          >
            <Crosshair size={16} />
          </button>
        </div>

        <div className="wb-divider" />

        {/* Color Swatches */}
        <div className="wb-tool-group">
          {palette.map((c) => (
            <button
              key={c.value}
              type="button"
              className={`wb-swatch ${color === c.value && tool !== 'eraser' && tool !== 'laser' ? 'active' : ''}`}
              style={{ backgroundColor: c.value }}
              title={c.name}
              onClick={() => {
                setColor(c.value);
                if (tool === 'eraser' || tool === 'laser') setTool('pen');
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
                <Square size={14} />
              </button>
              <button
                type="button"
                className={`wb-btn ${background === 'grid' ? 'active' : ''}`}
                onClick={() => onChangeBackground('grid')}
                title="Math Grid"
              >
                <Grid3X3 size={14} />
              </button>
              <button
                type="button"
                className={`wb-btn ${background === 'dots' ? 'active' : ''}`}
                onClick={() => onChangeBackground('dots')}
                title="Dot Grid"
              >
                <CircleDot size={14} />
              </button>
              <button
                type="button"
                className={`wb-btn ${background === 'ruled' ? 'active' : ''}`}
                onClick={() => onChangeBackground('ruled')}
                title="Ruled Lines"
              >
                <AlignJustify size={14} />
              </button>
            </div>
            <div className="wb-divider" />
          </>
        )}

        {/* Multi-page Derivation Switcher */}
        <div className="wb-tool-group wb-page-pager" title="Derivation pages for this question">
          <button
            type="button"
            className="wb-btn wb-size-btn"
            disabled={safePage <= 0}
            onClick={() => setCurrentPage((p) => Math.max(0, p - 1))}
            title="Previous Board Page"
          >
            <ChevronLeft size={15} />
          </button>
          <span className="wb-page-label">
            Pg {safePage + 1}/{pageCount}
          </span>
          <button
            type="button"
            className="wb-btn wb-size-btn"
            disabled={safePage >= pageCount - 1}
            onClick={() => setCurrentPage((p) => Math.min(pageCount - 1, p + 1))}
            title="Next Board Page"
          >
            <ChevronRight size={15} />
          </button>
          <button
            type="button"
            className="wb-btn"
            onClick={handleAddBoardPage}
            title="Add extra blank derivation page for this question"
          >
            <Plus size={14} />
            <span className="wb-hide-sm">Page</span>
          </button>
        </div>

        <div className="wb-divider" />

        {/* Undo / Redo / Clear / Save */}
        <div className="wb-tool-group">
          <button
            type="button"
            className="wb-btn"
            onClick={handleUndo}
            disabled={!canUndo}
            title="Undo"
          >
            <Undo2 size={16} />
          </button>
          <button
            type="button"
            className="wb-btn"
            onClick={handleRedo}
            disabled={!canRedo}
            title="Redo"
          >
            <Redo2 size={16} />
          </button>
          <button
            type="button"
            className="wb-btn wb-btn-danger"
            onClick={handleClear}
            title="Clear Current Board Page"
          >
            <Trash2 size={16} />
            <span className="wb-hide-sm">Clear</span>
          </button>
          {!transparent && (
            <button
              type="button"
              className="wb-btn"
              onClick={handleDownloadSnapshot}
              title="Save Current Board Page as PNG"
            >
              <Download size={15} />
            </button>
          )}
        </div>
      </div>

      {/* Drawing Surface + Fade-Out Laser Overlay */}
      <div
        ref={containerRef}
        className={`wb-surface ${!transparent ? `wb-bg-${background}` : ''}`}
      >
        {!transparent && getStrokes().length === 0 && (
          <div className="wb-watermark">
            <span>
              {tool === 'laser'
                ? 'Laser Pointer Active — point or trace freely'
                : isShapeTool(tool)
                  ? `Drag to draw ${tool === 'axes' ? 'X-Y coordinate axes' : tool}`
                  : 'Write, sketch, or work out steps here'}
            </span>
          </div>
        )}
        <canvas
          ref={canvasRef}
          className={`wb-canvas ${locked && tool !== 'laser' ? 'wb-locked' : ''} ${tool === 'laser' ? 'wb-laser-cursor' : ''}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
        />
        <canvas ref={laserCanvasRef} className="wb-laser-canvas" />
      </div>
    </div>
  );
};

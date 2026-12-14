import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  X,
  Upload,
  Scissors,
  ChevronLeft,
  ChevronRight,
  PlusCircle,
  FileText,
  Layers,
  Check,
  Sparkles,
  Image as ImageIcon,
  Columns,
  Wand2,
  Zap,
  Trash2,
  Hand,
} from 'lucide-react';
import { Question } from '../types';
import { createSampleWorksheetPdf } from '../utils/samplePdf';
import { processCapturedImage } from '../utils/imageScanFilter';
import {
  cropAndTrimCanvas,
  SlicedQuestion,
  slicePageQuestions,
} from '../utils/pdfSlicer';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingCount: number;
  currentQuestion: Question | null;
  onAddQuestion: (q: Question, jumpToIt?: boolean) => void;
  onAddMultipleQuestions: (qs: Question[]) => void;
  onAttachImageToCurrent: (target: 'question' | 'solution', dataUrl: string) => void;
}

interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const PdfStudioModal: React.FC<PdfStudioModalProps> = ({
  isOpen,
  onClose,
  existingCount,
  currentQuestion,
  onAddQuestion,
  onAddMultipleQuestions,
  onAttachImageToCurrent,
}) => {
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pdfName, setPdfName] = useState<string>('');
  const [numPages, setNumPages] = useState<number>(0);
  const [pageNum, setPageNum] = useState<number>(1);
  const [pageFitMode, setPageFitMode] = useState<'fit' | 'wide'>('fit');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Book 2-column, Mobile Scroll vs Snip, & Auto-Slice controls
  const [columns, setColumns] = useState<1 | 2>(2);
  const [splitRatio, setSplitRatio] = useState<number>(0.5);
  const [instantSnipMode, setInstantSnipMode] = useState<boolean>(false);
  const [pdfToolMode, setPdfToolMode] = useState<'scroll' | 'snip'>(() => {
    if (typeof window !== 'undefined') {
      const isTouchOrNarrow =
        window.innerWidth <= 820 ||
        Boolean(window.matchMedia?.('(pointer: coarse)').matches);
      return isTouchOrNarrow ? 'scroll' : 'snip';
    }
    return 'snip';
  });
  const [mobilePaneTab, setMobilePaneTab] = useState<'pdf' | 'queue'>('pdf');
  const [slicedQueue, setSlicedQueue] = useState<SlicedQuestion[]>([]);
  const [slicingBusy, setSlicingBusy] = useState<boolean>(false);

  const pageCanvasRef = useRef<HTMLCanvasElement>(null);
  const currentPdfPageRef = useRef<pdfjsLib.PDFPageProxy | null>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);

  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const [cropRect, setCropRect] = useState<CropRect | null>(null);
  const [snipDataUrl, setSnipDataUrl] = useState<string>('');

  const [qTitle, setQTitle] = useState<string>('');
  const [qSubject, setQSubject] = useState<string>('Worksheet');
  const [qCorrect, setQCorrect] = useState<string>('');
  const [qTimer, setQTimer] = useState<number>(45);
  const [qPoints, setQPoints] = useState<number>(10);
  const [qPrompt, setQPrompt] = useState<string>('');
  const [qExplanation, setQExplanation] = useState<string>('');
  const [statusFlash, setStatusFlash] = useState<string>('');
  const [batchImporting, setBatchImporting] = useState<boolean>(false);

  const flash = (msg: string) => {
    setStatusFlash(msg);
    setTimeout(() => setStatusFlash(''), 2800);
  };

  const loadPdfBytes = useCallback(async (bytes: Uint8Array, name: string) => {
    setIsLoading(true);
    setErrorMsg('');
    setCropRect(null);
    setSnipDataUrl('');
    setSlicedQueue([]);
    try {
      const loadingTask = pdfjsLib.getDocument({ data: bytes });
      const doc = await loadingTask.promise;
      setPdfDoc(doc);
      setPdfName(name);
      setNumPages(doc.numPages);
      setPageNum(1);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse PDF file.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    await loadPdfBytes(new Uint8Array(buffer), file.name);
    e.target.value = '';
  };

  const handleLoadSamplePdf = async () => {
    const bytes = createSampleWorksheetPdf();
    await loadPdfBytes(bytes, 'Sample_Book_And_Worksheet.pdf');
  };

  useEffect(() => {
    if (!isOpen || !pdfDoc) return;
    let cancelled = false;

    const renderPage = async () => {
      setIsLoading(true);
      try {
        const page = await pdfDoc.getPage(pageNum);
        if (cancelled) return;
        currentPdfPageRef.current = page;

        const baseViewport = page.getViewport({ scale: 1 });
        const containerW = scrollAreaRef.current?.clientWidth
          ? Math.max(360, scrollAreaRef.current.clientWidth - 40)
          : 640;
        const targetCssW =
          pageFitMode === 'wide' ? Math.max(containerW, 840) : Math.min(containerW, 740);
        const cssScale = targetCssW / baseViewport.width;
        const dprScale = cssScale * 2;

        const viewport = page.getViewport({ scale: dprScale });
        const canvas = pageCanvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.style.width = `${viewport.width / 2}px`;
        canvas.style.height = `${viewport.height / 2}px`;

        await page.render({ canvasContext: ctx, viewport }).promise;
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Could not render page.');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    renderPage();
    return () => {
      cancelled = true;
    };
  }, [isOpen, pdfDoc, pageNum, pageFitMode]);

  useEffect(() => {
    if (isOpen) {
      setQTitle(`PDF Question #${existingCount + 1}`);
    }
  }, [isOpen, existingCount]);

  if (!isOpen) return null;

  const extractSnipFromRect = (rect: CropRect): string | null => {
    const canvas = pageCanvasRef.current;
    if (!canvas) return null;
    const cssW = parseFloat(canvas.style.width) || canvas.clientWidth;
    const cssH = parseFloat(canvas.style.height) || canvas.clientHeight;
    if (!cssW || !cssH) return null;

    const scaleX = canvas.width / cssW;
    const scaleY = canvas.height / cssH;

    return cropAndTrimCanvas(
      canvas,
      rect.x * scaleX,
      rect.y * scaleY,
      rect.w * scaleX,
      rect.h * scaleY,
      14
    );
  };

  const handleUseWholePage = () => {
    const canvas = pageCanvasRef.current;
    if (!canvas) return;
    const cssW = parseFloat(canvas.style.width) || canvas.clientWidth;
    const cssH = parseFloat(canvas.style.height) || canvas.clientHeight;
    setCropRect({ x: 0, y: 0, w: cssW, h: cssH });
    setSnipDataUrl(canvas.toDataURL('image/png'));
  };

  const handleSnipHalfColumn = (side: 'left' | 'right') => {
    const canvas = pageCanvasRef.current;
    if (!canvas) return;
    const cssW = parseFloat(canvas.style.width) || canvas.clientWidth;
    const cssH = parseFloat(canvas.style.height) || canvas.clientHeight;
    if (!cssW || !cssH) return;
    const splitX = cssW * splitRatio;
    const rect: CropRect =
      side === 'left'
        ? { x: 0, y: 0, w: splitX, h: cssH }
        : { x: splitX, y: 0, w: cssW - splitX, h: cssH };
    const dataUrl = extractSnipFromRect(rect);
    if (dataUrl) {
      setCropRect(rect);
      setSnipDataUrl(dataUrl);
      setMobilePaneTab('queue');
      flash(`Captured ${side === 'left' ? 'Left' : 'Right'} column!`);
    }
  };

  const handleCleanSnipPreview = async () => {
    if (!snipDataUrl) return;
    const cleaned = await processCapturedImage(snipDataUrl, { cleanScan: true });
    setSnipDataUrl(cleaned);
    flash('Applied Book Scan Clean filter!');
  };

  const getRelCoords = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(box.width, e.clientX - box.left)),
      y: Math.max(0, Math.min(box.height, e.clientY - box.top)),
    };
  };

  const handleCropPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pdfDoc) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getRelCoords(e);
    dragStartRef.current = pt;
    setIsDragging(true);
    setCropRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const handleCropPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStartRef.current) return;
    const pt = getRelCoords(e);
    const start = dragStartRef.current;
    setCropRect({
      x: Math.min(start.x, pt.x),
      y: Math.min(start.y, pt.y),
      w: Math.abs(pt.x - start.x),
      h: Math.abs(pt.y - start.y),
    });
  };

  const handleCropPointerUp = () => {
    if (!isDragging) return;
    setIsDragging(false);
    dragStartRef.current = null;
    if (cropRect && cropRect.w > 18 && cropRect.h > 18) {
      const dataUrl = extractSnipFromRect(cropRect);
      if (dataUrl) {
        if (instantSnipMode) {
          const nextNum = slicedQueue.length + 1;
          setSlicedQueue((prev) => [
            ...prev,
            {
              id: `quick-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              title: `Page ${pageNum} — Snip #${nextNum}`,
              dataUrl,
              column: cropRect.x + cropRect.w / 2 < (pageCanvasRef.current?.clientWidth || 600) * splitRatio ? 1 : 2,
              correctAnswer: '',
              timerSeconds: qTimer,
            },
          ]);
          setCropRect(null);
          flash(`Captured Snip #${nextNum} into Queue!`);
        } else {
          setSnipDataUrl(dataUrl);
        }
      }
    }
  };

  const handleAutoSlicePage = async () => {
    if (!currentPdfPageRef.current || !pageCanvasRef.current) return;
    setSlicingBusy(true);
    try {
      const slices = await slicePageQuestions({
        page: currentPdfPageRef.current,
        canvas: pageCanvasRef.current,
        columns,
        splitRatio,
        pageNumber: pageNum,
        defaultTimer: qTimer,
      });
      if (slices.length === 0) {
        flash('Could not detect separate blocks — try drag-snipping directly.');
      } else {
        setSlicedQueue((prev) => [...prev, ...slices]);
        setMobilePaneTab('queue');
        flash(`Auto-sliced ${slices.length} questions (${columns === 2 ? 'Left → Right columns' : 'Single column'})!`);
      }
    } finally {
      setSlicingBusy(false);
    }
  };

  const handleAddAllQueued = () => {
    if (slicedQueue.length === 0) return;
    const newQuestions: Question[] = slicedQueue.map((item) => ({
      id: `q-slice-${item.id}`,
      title: item.title.trim() || 'Book Question',
      subject: qSubject.trim() || 'Book PDF',
      prompt: '',
      imageDataUrl: item.dataUrl,
      correctAnswer: item.correctAnswer.trim(),
      hint: '',
      explanation: '',
      timerSeconds: Math.max(5, item.timerSeconds || qTimer),
      points: Math.max(1, qPoints),
    }));
    onAddMultipleQuestions(newQuestions);
    setSlicedQueue([]);
    onClose();
  };

  const handleAddSnipQuestion = (jumpToIt: boolean) => {
    if (!snipDataUrl) return;
    const newQ: Question = {
      id: `q-pdf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: qTitle.trim() || `PDF Question #${existingCount + 1}`,
      subject: qSubject.trim() || 'PDF Worksheet',
      prompt: qPrompt.trim(),
      imageDataUrl: snipDataUrl,
      correctAnswer: qCorrect.trim(),
      hint: '',
      explanation: qExplanation.trim(),
      timerSeconds: Math.max(5, qTimer),
      points: Math.max(1, qPoints),
    };
    onAddQuestion(newQ, jumpToIt);
    setQTitle(`PDF Question #${existingCount + 2}`);
    setQPrompt('');
    setQCorrect('');
    setQExplanation('');
    setCropRect(null);
    setSnipDataUrl('');
    flash(jumpToIt ? 'Added & opened on Smart Panel!' : 'Added to question queue!');
    if (jumpToIt) onClose();
  };

  const handleBatchImportAllPages = async () => {
    if (!pdfDoc) return;
    setBatchImporting(true);
    try {
      const imported: Question[] = [];
      for (let p = 1; p <= numPages; p++) {
        const page = await pdfDoc.getPage(p);
        const viewport = page.getViewport({ scale: 1.85 });
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = viewport.width;
        tempCanvas.height = viewport.height;
        const ctx = tempCanvas.getContext('2d');
        if (!ctx) continue;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);
        await page.render({ canvasContext: ctx, viewport }).promise;

        imported.push({
          id: `q-pdf-page-${p}-${Date.now()}`,
          title: `${pdfName.replace(/\.pdf$/i, '')} — Page ${p}`,
          subject: qSubject.trim() || 'PDF Page',
          prompt: '',
          imageDataUrl: tempCanvas.toDataURL('image/png'),
          correctAnswer: '',
          hint: '',
          explanation: '',
          timerSeconds: Math.max(5, qTimer),
          points: Math.max(1, qPoints),
        });
      }
      onAddMultipleQuestions(imported);
      flash(`Imported all ${imported.length} pages!`);
      onClose();
    } finally {
      setBatchImporting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-shell modal-xl pdf-studio-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-group">
            <FileText size={22} className="accent-icon" />
            <div>
              <h2>PDF Book & Question Studio</h2>
              <p>
                For 2-column books: choose <strong>2 Columns</strong> + <strong>Auto-Slice Page</strong>, or turn on <strong>1-Drag Multi-Snip</strong> to rapid-capture questions!
              </p>
            </div>
          </div>
          <div className="modal-header-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden-input"
              onChange={handleFileChange}
            />
            <button type="button" className="btn btn-secondary" onClick={handleLoadSamplePdf}>
              <Sparkles size={16} />
              <span>Try Sample PDF</span>
            </button>
            <button type="button" className="btn btn-primary" onClick={() => fileInputRef.current?.click()}>
              <Upload size={16} />
              <span>Upload PDF</span>
            </button>
            <button type="button" className="icon-close-btn" onClick={onClose}>
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="pdf-mobile-pane-tabs">
          <button
            type="button"
            className={mobilePaneTab === 'pdf' ? 'active' : ''}
            onClick={() => setMobilePaneTab('pdf')}
          >
            1. PDF Page
          </button>
          <button
            type="button"
            className={mobilePaneTab === 'queue' ? 'active' : ''}
            onClick={() => setMobilePaneTab('queue')}
          >
            2. Queue &amp; Add ({slicedQueue.length || (snipDataUrl ? 1 : 0)})
          </button>
        </div>

        <div className={`pdf-studio-body mobile-tab-${mobilePaneTab}`}>
          <div className="pdf-viewer-pane">
            {pdfDoc ? (
              <>
                <div className="pdf-toolbar">
                  <div className="pdf-nav">
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      disabled={pageNum <= 1}
                      onClick={() => {
                        setPageNum((p) => Math.max(1, p - 1));
                        setCropRect(null);
                      }}
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <span className="pdf-page-label">
                      Page <strong>{pageNum}</strong> / {numPages}
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      disabled={pageNum >= numPages}
                      onClick={() => {
                        setPageNum((p) => Math.min(numPages, p + 1));
                        setCropRect(null);
                      }}
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>

                  {/* Scroll vs Snip mode toggle — prevents accidental cuts while scrolling on phones */}
                  <div className="segmented-pills" title="Switch between Scroll (finger pan) and Snip Cut">
                    <button
                      type="button"
                      className={pdfToolMode === 'scroll' ? 'active' : ''}
                      onClick={() => setPdfToolMode('scroll')}
                    >
                      <Hand size={13} /> Scroll
                    </button>
                    <button
                      type="button"
                      className={pdfToolMode === 'snip' ? 'active' : ''}
                      onClick={() => setPdfToolMode('snip')}
                    >
                      <Scissors size={13} /> Snip Cut
                    </button>
                  </div>

                  {/* Book Column Mode + Divider Slider */}
                  <div className="book-col-controls">
                    <div className="segmented-pills">
                      <button
                        type="button"
                        className={columns === 1 ? 'active' : ''}
                        onClick={() => setColumns(1)}
                        title="Single column page"
                      >
                        1 Col
                      </button>
                      <button
                        type="button"
                        className={columns === 2 ? 'active' : ''}
                        onClick={() => setColumns(2)}
                        title="Book page split into Left & Right columns"
                      >
                        <Columns size={13} /> 2 Cols
                      </button>
                    </div>

                    {columns === 2 && (
                      <>
                        <label className="col-split-slider" title="Adjust center column split line">
                          <span>Split {Math.round(splitRatio * 100)}%</span>
                          <input
                            type="range"
                            min={35}
                            max={65}
                            value={Math.round(splitRatio * 100)}
                            onChange={(e) => setSplitRatio(Number(e.target.value) / 100)}
                          />
                        </label>
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          disabled={isLoading}
                          onClick={() => handleSnipHalfColumn('left')}
                          title="Quickly extract the Left Column of this 2-column book page"
                        >
                          <span>Snip L</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          disabled={isLoading}
                          onClick={() => handleSnipHalfColumn('right')}
                          title="Quickly extract the Right Column of this 2-column book page"
                        >
                          <span>Snip R</span>
                        </button>
                      </>
                    )}
                  </div>

                  <div className="pdf-quick-actions">
                    <button
                      type="button"
                      className="btn btn-sm btn-accent"
                      disabled={slicingBusy || isLoading}
                      onClick={handleAutoSlicePage}
                      title="Automatically detect & extract all stacked questions on this page"
                    >
                      <Wand2 size={15} />
                      <span>{slicingBusy ? 'Slicing...' : 'Auto-Slice Page'}</span>
                    </button>

                    <button
                      type="button"
                      className={`btn btn-sm ${instantSnipMode ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => {
                        setInstantSnipMode((m) => {
                          const next = !m;
                          if (next) setPdfToolMode('snip');
                          return next;
                        });
                      }}
                      title="When ON, every drag rectangle immediately adds to the Question Queue!"
                    >
                      <Zap size={14} />
                      <span>{instantSnipMode ? 'Multi-Snip ON' : '1-Drag Multi-Snip'}</span>
                    </button>

                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={() => setPageFitMode((m) => (m === 'fit' ? 'wide' : 'fit'))}
                    >
                      <span>{pageFitMode === 'fit' ? 'Wide View' : 'Fit View'}</span>
                    </button>

                    <button type="button" className="btn btn-sm btn-secondary" onClick={handleUseWholePage}>
                      <ImageIcon size={15} />
                    </button>

                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      disabled={batchImporting}
                      onClick={handleBatchImportAllPages}
                      title="Import every page as 1 question each"
                    >
                      <Layers size={15} />
                      <span>All Pages</span>
                    </button>
                  </div>
                </div>

                <div ref={scrollAreaRef} className="pdf-scroll-area">
                  <div className="pdf-instruction-pill">
                    {pdfToolMode === 'scroll' ? <Hand size={14} /> : <Scissors size={14} />}
                    <span>
                      {pdfToolMode === 'scroll'
                        ? 'Scroll Mode: Swipe freely up & down without cutting. Tap "Snip Cut" or "Auto-Slice Page" when ready.'
                        : instantSnipMode
                          ? 'Multi-Snip ON: Drag boxes around Q1, Q2, Q3... each drag queues automatically!'
                          : columns === 2
                            ? '2-Column Book Mode: Click "Auto-Slice Page" above, or drag a box to cut.'
                            : 'Snip Cut Mode: Drag a rectangle anywhere on the page to cut a question.'}
                    </span>
                  </div>

                  <div className="pdf-canvas-stage">
                    <canvas ref={pageCanvasRef} className="pdf-page-canvas" />
                    {/* Visual 2-Column Split Line */}
                    {columns === 2 && (
                      <div
                        className="pdf-col-divider-guide"
                        style={{ left: `${splitRatio * 100}%` }}
                      >
                        <span className="col-guide-tag left">Col 1</span>
                        <span className="col-guide-tag right">Col 2</span>
                      </div>
                    )}
                    <div
                      ref={overlayRef}
                      className={`pdf-crop-overlay ${pdfToolMode === 'scroll' ? 'mode-scroll' : 'mode-snip'}`}
                      onPointerDown={pdfToolMode === 'snip' ? handleCropPointerDown : undefined}
                      onPointerMove={pdfToolMode === 'snip' ? handleCropPointerMove : undefined}
                      onPointerUp={pdfToolMode === 'snip' ? handleCropPointerUp : undefined}
                    >
                      {cropRect && cropRect.w > 4 && cropRect.h > 4 && (
                        <div
                          className="pdf-crop-box"
                          style={{
                            left: cropRect.x,
                            top: cropRect.y,
                            width: cropRect.w,
                            height: cropRect.h,
                          }}
                        />
                      )}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div
                className="pdf-empty-dropzone"
                onDragOver={(e) => e.preventDefault()}
                onDrop={async (e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files?.[0];
                  if (file && file.type === 'application/pdf') {
                    const buffer = await file.arrayBuffer();
                    await loadPdfBytes(new Uint8Array(buffer), file.name);
                  }
                }}
              >
                <FileText size={54} className="empty-pdf-icon" />
                <h3>Drop your book or worksheet PDF here</h3>
                <p>
                  Supports <strong>2-column book layouts</strong> with stacked questions! Auto-slice an entire page into separate questions in one click, or rapid-snip down each column.
                </p>
                {errorMsg && <div className="error-banner">{errorMsg}</div>}
                <div className="empty-actions">
                  <button type="button" className="btn btn-primary btn-lg" onClick={() => fileInputRef.current?.click()}>
                    <Upload size={18} />
                    <span>Choose PDF from Computer</span>
                  </button>
                  <button type="button" className="btn btn-secondary btn-lg" onClick={handleLoadSamplePdf}>
                    <Sparkles size={18} />
                    <span>Load Sample 2-Column Book PDF</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="pdf-builder-pane">
            {statusFlash && (
              <div className="flash-banner">
                <Check size={16} />
                <span>{statusFlash}</span>
              </div>
            )}

            {/* Sliced / Multi-Snip Batch Queue */}
            {slicedQueue.length > 0 && (
              <div className="slice-queue-section">
                <div className="slice-queue-head">
                  <h3>Extracted Queue ({slicedQueue.length})</h3>
                  <div className="slice-queue-head-btns">
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={() => setSlicedQueue([])}
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={handleAddAllQueued}
                    >
                      <Check size={14} />
                      <span>Add All {slicedQueue.length} to Board</span>
                    </button>
                  </div>
                </div>

                <div className="slice-queue-list">
                  {slicedQueue.map((item, idx) => (
                    <div key={item.id} className="slice-queue-card">
                      <div className="slice-card-top">
                        <span className="slice-col-badge">Col {item.column}</span>
                        <input
                          type="text"
                          value={item.title}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSlicedQueue((prev) =>
                              prev.map((s, i) => (i === idx ? { ...s, title: val } : s))
                            );
                          }}
                        />
                        <button
                          type="button"
                          className="slice-del-btn"
                          title="Remove this slice"
                          onClick={() =>
                            setSlicedQueue((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      <img src={item.dataUrl} alt={item.title} className="slice-thumb" />
                      <div className="slice-card-bottom">
                        <input
                          type="text"
                          placeholder="Final answer (optional)"
                          value={item.correctAnswer}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSlicedQueue((prev) =>
                              prev.map((s, i) => (i === idx ? { ...s, correctAnswer: val } : s))
                            );
                          }}
                        />
                        <input
                          type="number"
                          min={5}
                          max={600}
                          value={item.timerSeconds}
                          title="Timer (seconds)"
                          onChange={(e) => {
                            const val = Number(e.target.value) || 30;
                            setSlicedQueue((prev) =>
                              prev.map((s, i) => (i === idx ? { ...s, timerSeconds: val } : s))
                            );
                          }}
                        />
                        <span>s</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Single Snip Builder */}
            <div className="builder-section">
              <h3>{slicedQueue.length > 0 ? 'Single Snip Preview' : '1. Snip Preview'}</h3>
              {snipDataUrl ? (
                <div className="snip-preview-box">
                  <img src={snipDataUrl} alt="Snipped PDF region" />
                  <div style={{ marginTop: '8px', display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={handleCleanSnipPreview}
                      title="Whiten yellow/gray scanned background and sharpen ink"
                    >
                      <Sparkles size={14} />
                      <span>Book Scan Clean</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="snip-placeholder">
                  <Scissors size={24} />
                  <span>
                    {pdfDoc
                      ? 'Use "Auto-Slice Page" for all questions, or drag across a single question.'
                      : 'Load a PDF first to extract or snip questions.'}
                  </span>
                </div>
              )}

              {snipDataUrl && currentQuestion && (
                <div className="attach-current-row">
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => {
                      onAttachImageToCurrent('question', snipDataUrl);
                      flash('Updated current question image!');
                    }}
                  >
                    Replace Current Q Image
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => {
                      onAttachImageToCurrent('solution', snipDataUrl);
                      flash('Attached as Current Q Solution!');
                    }}
                  >
                    Set as Current Solution
                  </button>
                </div>
              )}
            </div>

            <div className="builder-section">
              <h3>Default Settings & Single Snip Info</h3>
              <div className="form-grid">
                <label className="form-field">
                  <span>Question Title</span>
                  <input
                    type="text"
                    value={qTitle}
                    onChange={(e) => setQTitle(e.target.value)}
                    placeholder="e.g. Q1 — Kinematics"
                  />
                </label>

                <label className="form-field">
                  <span>Subject / Tag</span>
                  <input
                    type="text"
                    value={qSubject}
                    onChange={(e) => setQSubject(e.target.value)}
                    placeholder="Math / Science"
                  />
                </label>

                <label className="form-field full-width">
                  <span>Final / Expected Answer</span>
                  <input
                    type="text"
                    value={qCorrect}
                    onChange={(e) => setQCorrect(e.target.value)}
                    placeholder="e.g. 4 hours, 190, or x = 7"
                  />
                </label>

                <label className="form-field">
                  <span>Timer (seconds)</span>
                  <input
                    type="number"
                    min={5}
                    max={900}
                    value={qTimer}
                    onChange={(e) => setQTimer(Number(e.target.value) || 30)}
                  />
                </label>

                <label className="form-field">
                  <span>Points</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={qPoints}
                    onChange={(e) => setQPoints(Number(e.target.value) || 10)}
                  />
                </label>
              </div>

              <label className="form-field full-width">
                <span>Optional Extra Prompt / Note</span>
                <input
                  type="text"
                  value={qPrompt}
                  onChange={(e) => setQPrompt(e.target.value)}
                  placeholder="Optional caption shown above the PDF snip"
                />
              </label>

              <label className="form-field full-width">
                <span>Teacher Explanation (shown after Answer Check)</span>
                <textarea
                  rows={2}
                  value={qExplanation}
                  onChange={(e) => setQExplanation(e.target.value)}
                  placeholder="Step-by-step reasoning revealed when checking answer..."
                />
              </label>
            </div>

            <div className="builder-footer-actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!snipDataUrl}
                onClick={() => handleAddSnipQuestion(false)}
              >
                <PlusCircle size={17} />
                <span>Add & Keep Snipping</span>
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!snipDataUrl}
                onClick={() => handleAddSnipQuestion(true)}
              >
                <Check size={17} />
                <span>Add & Show on Board</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

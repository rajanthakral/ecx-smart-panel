import React, { useRef, useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  Copy,
  ArrowUp,
  ArrowDown,
  Download,
  Upload,
  RotateCcw,
  Image as ImageIcon,
  FileText,
  Clock,
  Check,
} from 'lucide-react';
import { DeckExport, Question } from '../types';

interface QuestionEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  deckTitle: string;
  onChangeDeckTitle: (title: string) => void;
  questions: Question[];
  activeIndex: number;
  onSelectQuestionIndex: (idx: number) => void;
  onUpdateQuestions: (next: Question[]) => void;
  onOpenPdfStudio: () => void;
  onResetDemo: () => void;
}

const TIMER_PRESETS = [15, 30, 45, 60, 90, 120, 180];

export const QuestionEditorModal: React.FC<QuestionEditorModalProps> = ({
  isOpen,
  onClose,
  deckTitle,
  onChangeDeckTitle,
  questions,
  activeIndex,
  onSelectQuestionIndex,
  onUpdateQuestions,
  onOpenPdfStudio,
  onResetDemo,
}) => {
  const [selectedIdx, setSelectedIdx] = useState<number>(activeIndex);
  const [bulkSeconds, setBulkSeconds] = useState<number>(45);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const qImageInputRef = useRef<HTMLInputElement>(null);
  const solImageInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const safeIdx = Math.min(Math.max(0, selectedIdx), Math.max(0, questions.length - 1));
  const current = questions[safeIdx] || null;

  const updateCurrent = (patch: Partial<Question>) => {
    if (!current) return;
    const next = questions.map((q, idx) => (idx === safeIdx ? { ...q, ...patch } : q));
    onUpdateQuestions(next);
  };

  const handleAddBlank = () => {
    const newQ: Question = {
      id: `q-custom-${Date.now()}`,
      title: `Question ${questions.length + 1}`,
      subject: 'General',
      prompt: 'Type your question here or paste/upload an image...',
      correctAnswer: '',
      hint: '',
      explanation: '',
      timerSeconds: 45,
      points: 10,
    };
    const next = [...questions, newQ];
    onUpdateQuestions(next);
    setSelectedIdx(next.length - 1);
  };

  const handleDuplicate = (idx: number) => {
    const src = questions[idx];
    if (!src) return;
    const copy: Question = {
      ...src,
      id: `q-copy-${Date.now()}`,
      title: `${src.title} (Copy)`,
    };
    const next = [...questions.slice(0, idx + 1), copy, ...questions.slice(idx + 1)];
    onUpdateQuestions(next);
    setSelectedIdx(idx + 1);
  };

  const handleDelete = (idx: number) => {
    if (questions.length <= 1) return;
    const next = questions.filter((_, i) => i !== idx);
    onUpdateQuestions(next);
    setSelectedIdx(Math.max(0, Math.min(idx, next.length - 1)));
  };

  const handleMove = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= questions.length) return;
    const next = [...questions];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    onUpdateQuestions(next);
    setSelectedIdx(target);
  };

  const handleImageFile = (target: 'question' | 'solution', file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        if (target === 'question') {
          updateCurrent({ imageDataUrl: reader.result });
        } else {
          updateCurrent({ solutionImageDataUrl: reader.result });
        }
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePasteImage = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          handleImageFile('question', file);
          e.preventDefault();
          break;
        }
      }
    }
  };

  const handleExportDeck = () => {
    const payload: DeckExport = {
      version: 1,
      deckTitle,
      questions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${deckTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'smartpanel-deck'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportDeck = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as DeckExport;
      if (Array.isArray(parsed.questions) && parsed.questions.length > 0) {
        onUpdateQuestions(parsed.questions);
        if (parsed.deckTitle) onChangeDeckTitle(parsed.deckTitle);
        setSelectedIdx(0);
      }
    } catch {
      alert('Invalid deck JSON file.');
    }
    e.target.value = '';
  };

  const handleApplyBulkTimer = () => {
    const secs = Math.max(5, Math.min(900, bulkSeconds));
    onUpdateQuestions(questions.map((q) => ({ ...q, timerSeconds: secs })));
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-shell modal-xl editor-modal"
        onClick={(e) => e.stopPropagation()}
        onPaste={handlePasteImage}
      >
        <div className="modal-header">
          <div className="modal-title-group">
            <div>
              <h2>Master Question & Deck Editor</h2>
              <p>Full control: edit any question, paste screenshots (Ctrl+V), reorder, set timers, or export/import JSON.</p>
            </div>
          </div>

          <div className="modal-header-actions">
            <input
              ref={jsonInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden-input"
              onChange={handleImportDeck}
            />
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenPdfStudio}>
              <FileText size={15} />
              <span>PDF Snipper</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => jsonInputRef.current?.click()}
            >
              <Upload size={15} />
              <span>Import JSON</span>
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportDeck}>
              <Download size={15} />
              <span>Export JSON</span>
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onResetDemo}>
              <RotateCcw size={15} />
              <span>Reset Demo</span>
            </button>
            <button type="button" className="icon-close-btn" onClick={onClose}>
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="editor-deck-bar">
          <label className="deck-title-field">
            <span>Session / Deck Name:</span>
            <input
              type="text"
              value={deckTitle}
              onChange={(e) => onChangeDeckTitle(e.target.value)}
            />
          </label>
          <div className="bulk-timer-box">
            <Clock size={15} />
            <span>Set all timers:</span>
            <input
              type="number"
              min={5}
              max={900}
              value={bulkSeconds}
              onChange={(e) => setBulkSeconds(Number(e.target.value) || 30)}
            />
            <span>sec</span>
            <button type="button" className="btn btn-sm btn-secondary" onClick={handleApplyBulkTimer}>
              Apply All
            </button>
          </div>
        </div>

        <div className="editor-body">
          <div className="editor-sidebar">
            <div className="editor-sidebar-top">
              <span>Questions ({questions.length})</span>
              <button type="button" className="btn btn-primary btn-sm" onClick={handleAddBlank}>
                <Plus size={15} />
                <span>New Q</span>
              </button>
            </div>
            <div className="editor-q-list">
              {questions.map((q, idx) => (
                <div
                  key={q.id}
                  className={`editor-q-item ${idx === safeIdx ? 'active' : ''}`}
                  onClick={() => setSelectedIdx(idx)}
                >
                  <div className="editor-q-meta">
                    <span className="q-num-badge">Q{idx + 1}</span>
                    {q.subject && <span className="q-type-tag">{q.subject}</span>}
                    <span className="q-time-tag">{q.timerSeconds}s</span>
                  </div>
                  <div className="editor-q-title">{q.title || 'Untitled Question'}</div>
                  <div className="editor-q-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      title="Move Up"
                      disabled={idx === 0}
                      onClick={() => handleMove(idx, -1)}
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      title="Move Down"
                      disabled={idx === questions.length - 1}
                      onClick={() => handleMove(idx, 1)}
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button type="button" title="Duplicate" onClick={() => handleDuplicate(idx)}>
                      <Copy size={13} />
                    </button>
                    <button
                      type="button"
                      title="Delete"
                      disabled={questions.length <= 1}
                      onClick={() => handleDelete(idx)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {current && (
            <div className="editor-form-pane">
              <div className="editor-form-header">
                <h3>Editing Q{safeIdx + 1}</h3>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    onSelectQuestionIndex(safeIdx);
                    onClose();
                  }}
                >
                  <Check size={15} />
                  <span>Present Q{safeIdx + 1} on Board</span>
                </button>
              </div>

              <div className="form-grid">
                <label className="form-field">
                  <span>Title</span>
                  <input
                    type="text"
                    value={current.title}
                    onChange={(e) => updateCurrent({ title: e.target.value })}
                  />
                </label>

                <label className="form-field">
                  <span>Subject / Topic Badge</span>
                  <input
                    type="text"
                    value={current.subject}
                    onChange={(e) => updateCurrent({ subject: e.target.value })}
                  />
                </label>

                <label className="form-field">
                  <span>Expected / Final Answer</span>
                  <input
                    type="text"
                    value={current.correctAnswer}
                    onChange={(e) => updateCurrent({ correctAnswer: e.target.value })}
                    placeholder="e.g. 46, 3 hours, or x = 7"
                  />
                </label>

                <label className="form-field">
                  <span>Points</span>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={current.points}
                    onChange={(e) => updateCurrent({ points: Number(e.target.value) || 10 })}
                  />
                </label>
              </div>

              <div className="form-field full-width">
                <span>Countdown Timer (Seconds)</span>
                <div className="timer-preset-row">
                  <input
                    type="number"
                    min={5}
                    max={1200}
                    value={current.timerSeconds}
                    onChange={(e) => updateCurrent({ timerSeconds: Math.max(5, Number(e.target.value) || 30) })}
                  />
                  {TIMER_PRESETS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      className={`preset-pill ${current.timerSeconds === sec ? 'active' : ''}`}
                      onClick={() => updateCurrent({ timerSeconds: sec })}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>

              <label className="form-field full-width">
                <span>Question Text Prompt</span>
                <textarea
                  rows={3}
                  value={current.prompt}
                  onChange={(e) => updateCurrent({ prompt: e.target.value })}
                  placeholder="Write question text (optional if using a PDF snip image)"
                />
              </label>

              <div className="editor-images-row">
                <div className="editor-image-card">
                  <div className="editor-image-head">
                    <span>Question Image / PDF Snip (or Ctrl+V paste)</span>
                    <div className="editor-image-btns">
                      <input
                        ref={qImageInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden-input"
                        onChange={(e) => handleImageFile('question', e.target.files?.[0])}
                      />
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        onClick={() => qImageInputRef.current?.click()}
                      >
                        <ImageIcon size={14} />
                        <span>Upload</span>
                      </button>
                      {current.imageDataUrl && (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => updateCurrent({ imageDataUrl: undefined })}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                  {current.imageDataUrl ? (
                    <img src={current.imageDataUrl} alt="Question preview" className="editor-img-thumb" />
                  ) : (
                    <div className="editor-img-empty">No question image attached</div>
                  )}
                </div>

                <div className="editor-image-card">
                  <div className="editor-image-head">
                    <span>Solution Image (shown on Check)</span>
                    <div className="editor-image-btns">
                      <input
                        ref={solImageInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden-input"
                        onChange={(e) => handleImageFile('solution', e.target.files?.[0])}
                      />
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        onClick={() => solImageInputRef.current?.click()}
                      >
                        <ImageIcon size={14} />
                        <span>Upload</span>
                      </button>
                      {current.solutionImageDataUrl && (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => updateCurrent({ solutionImageDataUrl: undefined })}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                  {current.solutionImageDataUrl ? (
                    <img src={current.solutionImageDataUrl} alt="Solution preview" className="editor-img-thumb" />
                  ) : (
                    <div className="editor-img-empty">No solution image attached</div>
                  )}
                </div>
              </div>

              <div className="form-grid">
                <label className="form-field">
                  <span>Hint (optional)</span>
                  <input
                    type="text"
                    value={current.hint}
                    onChange={(e) => updateCurrent({ hint: e.target.value })}
                    placeholder="Helpful clue for students"
                  />
                </label>
                <label className="form-field">
                  <span>Explanation / Solution Notes</span>
                  <textarea
                    rows={2}
                    value={current.explanation}
                    onChange={(e) => updateCurrent({ explanation: e.target.value })}
                    placeholder="Shown when teacher checks the final answer"
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

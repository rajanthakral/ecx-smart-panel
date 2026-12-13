import React, { useEffect, useState } from 'react';
import {
  Smartphone,
  KeyRound,
  Plus,
  FileText,
  Edit3,
  Trash2,
  LogOut,
  Monitor,
  Palette,
  Check,
  RefreshCw,
  ShieldCheck,
  BookOpen,
  UserPlus,
  Lock,
} from 'lucide-react';
import {
  BoardLayout,
  BoardTheme,
  CanvasBackground,
  Question,
  TeacherDeck,
  TeacherProfile,
} from '../types';
import {
  deleteTeacherDeck,
  fetchTeachers,
  generateUnlockCode,
  loginTeacher,
  registerTeacher,
  saveTeacherDeck,
  updateTeacherProfile,
} from '../utils/api';
import { PdfStudioModal } from './PdfStudioModal';
import { QuestionEditorModal } from './QuestionEditorModal';

interface MobileTeacherPortalProps {
  onGoToSmartPanel: () => void;
}

const ACCENT_OPTIONS = [
  { name: 'ECX Amber-Orange', value: '#f59e0b' },
  { name: 'ECX Blaze Orange', value: '#f97316' },
  { name: 'Sky Cyan', value: '#38bdf8' },
  { name: 'Emerald', value: '#10b981' },
  { name: 'Royal Indigo', value: '#6366f1' },
  { name: 'Coral Rose', value: '#f43f5e' },
];

export const MobileTeacherPortal: React.FC<MobileTeacherPortalProps> = ({
  onGoToSmartPanel,
}) => {
  const [teachers, setTeachers] = useState<TeacherProfile[]>([]);
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>('');
  const [passcode, setPasscode] = useState<string>('');
  const [authError, setAuthError] = useState<string>('');
  const [authBusy, setAuthBusy] = useState<boolean>(false);

  // Register new teacher mode
  const [registerMode, setRegisterMode] = useState<boolean>(false);
  const [regName, setRegName] = useState<string>('');
  const [regSubject, setRegSubject] = useState<string>('');
  const [regPasscode, setRegPasscode] = useState<string>('');
  const [regAccent, setRegAccent] = useState<string>('#f59e0b');
  const [regTheme, setRegTheme] = useState<BoardTheme>('dark');

  // Logged-in state
  const [token, setToken] = useState<string>('');
  const [me, setMe] = useState<TeacherProfile | null>(null);
  const [decks, setDecks] = useState<TeacherDeck[]>([]);
  const [activeTab, setActiveTab] = useState<'decks' | 'interface'>('decks');

  // Editing deck in mobile portal
  const [editingDeckId, setEditingDeckId] = useState<string | null>(null);
  const [pdfModalOpen, setPdfModalOpen] = useState<boolean>(false);
  const [editorModalOpen, setEditorModalOpen] = useState<boolean>(false);

  // Active generated unlock code
  const [unlockInfo, setUnlockInfo] = useState<{
    code: string;
    expiresAt: number;
    deckTitle: string;
  } | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [statusToast, setStatusToast] = useState<string>('');

  const showToast = (msg: string) => {
    setStatusToast(msg);
    setTimeout(() => setStatusToast(''), 2800);
  };

  useEffect(() => {
    fetchTeachers()
      .then((list) => {
        setTeachers(list);
        if (list.length > 0) setSelectedTeacherId(list[0].id);
      })
      .catch((err) => setAuthError(err.message));
  }, []);

  // Countdown for generated unlock code
  useEffect(() => {
    if (!unlockInfo) return;
    const tick = () => {
      const rem = Math.max(0, Math.ceil((unlockInfo.expiresAt - Date.now()) / 1000));
      setSecondsLeft(rem);
      if (rem === 0) {
        setUnlockInfo(null);
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [unlockInfo]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeacherId || !passcode) return;
    setAuthBusy(true);
    setAuthError('');
    try {
      const res = await loginTeacher(selectedTeacherId, passcode);
      setToken(res.token);
      setMe(res.teacher);
      setDecks(res.decks);
      setPasscode('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError('');
    try {
      const res = await registerTeacher({
        name: regName,
        subject: regSubject || 'General',
        passcode: regPasscode,
        accentColor: regAccent,
        boardTheme: regTheme,
        defaultLayout: 'split',
        canvasBg: 'grid',
        greeting: `Welcome to ${regName}'s Class!`,
      });
      setToken(res.token);
      setMe(res.teacher);
      setDecks(res.decks);
      setTeachers((prev) => [...prev, res.teacher]);
      setRegisterMode(false);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCreateDeck = async () => {
    if (!token || !me) return;
    const newDeck: TeacherDeck = {
      id: `deck-${Date.now()}`,
      title: `New Lesson (${decks.length + 1})`,
      updatedAt: Date.now(),
      questions: [
        {
          id: `q-${Date.now()}`,
          title: 'Question 1',
          subject: me.subject,
          prompt: 'Edit or upload a PDF to add questions here...',
          correctAnswer: '',
          hint: '',
          explanation: '',
          timerSeconds: 45,
          points: 10,
        },
      ],
    };
    const res = await saveTeacherDeck(token, newDeck);
    setDecks(res.decks);
    setEditingDeckId(res.deck.id);
    showToast('New lesson deck created!');
  };

  const handlePersistDeck = async (updatedDeck: TeacherDeck) => {
    if (!token) return;
    const res = await saveTeacherDeck(token, updatedDeck);
    setDecks(res.decks);
    showToast('Saved to your teacher profile!');
  };

  const handleDeleteDeck = async (deckId: string) => {
    if (!token || decks.length <= 1) return;
    const res = await deleteTeacherDeck(token, deckId);
    setDecks(res.decks);
    showToast('Deck deleted.');
  };

  const handleGenerateCode = async (deckId: string) => {
    if (!token) return;
    try {
      const res = await generateUnlockCode(token, deckId);
      setUnlockInfo({
        code: res.code,
        expiresAt: res.expiresAt,
        deckTitle: res.deckTitle,
      });
      showToast('Unique unlock code generated!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not generate code');
    }
  };

  const handleSaveInterface = async () => {
    if (!token || !me) return;
    const res = await updateTeacherProfile(token, me);
    setMe(res.teacher);
    showToast('Your Smart Panel interface is saved!');
  };

  const editingDeck = decks.find((d) => d.id === editingDeckId) || decks[0] || null;

  // ==================== LOGIN / REGISTER VIEW ====================
  if (!me) {
    return (
      <div className="mobile-portal-shell">
        <div className="mobile-top-bar">
          <div className="mobile-brand">
            <img src="/ecx-logo-dark.png" alt="ECX" className="ecx-mini-logo" />
            <span>ECX Teacher Portal</span>
          </div>
          <button type="button" className="btn btn-sm btn-secondary" onClick={onGoToSmartPanel}>
            <Monitor size={15} />
            <span>Smart Panel View</span>
          </button>
        </div>

        <div className="mobile-auth-wrap">
          <div className="mobile-auth-card">
            <div className="mobile-auth-tabs">
              <button
                type="button"
                className={!registerMode ? 'active' : ''}
                onClick={() => {
                  setRegisterMode(false);
                  setAuthError('');
                }}
              >
                <KeyRound size={15} /> Teacher Sign In
              </button>
              <button
                type="button"
                className={registerMode ? 'active' : ''}
                onClick={() => {
                  setRegisterMode(true);
                  setAuthError('');
                }}
              >
                <UserPlus size={15} /> New Teacher
              </button>
            </div>

            {!registerMode ? (
              <form className="mobile-form" onSubmit={handleLogin}>
                <h2>Select Your Teacher Profile</h2>
                <p className="mobile-sub">
                  Prepare PDF questions at home, customize your board interface, and generate a one-time unlock code at coaching.
                </p>

                <div className="teacher-select-grid">
                  {teachers.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`teacher-pick-card ${selectedTeacherId === t.id ? 'selected' : ''}`}
                      style={{ '--t-accent': t.accentColor } as React.CSSProperties}
                      onClick={() => setSelectedTeacherId(t.id)}
                    >
                      <span className="teacher-color-dot" style={{ background: t.accentColor }} />
                      <div className="teacher-pick-info">
                        <strong>{t.name}</strong>
                        <span>{t.subject}</span>
                      </div>
                      <span className="teacher-theme-pill">{t.boardTheme}</span>
                    </button>
                  ))}
                </div>

                <label className="form-field">
                  <span>Enter Your Personal Passcode</span>
                  <input
                    type="password"
                    inputMode="numeric"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Enter passcode..."
                    required
                  />
                </label>

                <div className="demo-passcode-hint">
                  <Lock size={13} />
                  <span>Demo passcodes: Aarav Sir = <strong>1234</strong> &bull; Priya Ma&apos;am = <strong>5678</strong></span>
                </div>

                {authError && <div className="error-banner">{authError}</div>}

                <button type="submit" className="btn btn-primary btn-lg" disabled={authBusy}>
                  {authBusy ? 'Signing In...' : 'Open My Teacher Workspace'}
                </button>
              </form>
            ) : (
              <form className="mobile-form" onSubmit={handleRegister}>
                <h2>Create Your Teacher Interface</h2>
                <label className="form-field">
                  <span>Teacher Name</span>
                  <input
                    type="text"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="e.g. Rohit Sir"
                    required
                  />
                </label>
                <label className="form-field">
                  <span>Subject</span>
                  <input
                    type="text"
                    value={regSubject}
                    onChange={(e) => setRegSubject(e.target.value)}
                    placeholder="e.g. Biology"
                  />
                </label>
                <label className="form-field">
                  <span>Personal Passcode (min 4 chars)</span>
                  <input
                    type="password"
                    value={regPasscode}
                    onChange={(e) => setRegPasscode(e.target.value)}
                    placeholder="e.g. 2468"
                    required
                  />
                </label>
                <div className="form-field">
                  <span>Your Interface Color</span>
                  <div className="accent-swatch-row">
                    {ACCENT_OPTIONS.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        className={`accent-swatch-btn ${regAccent === c.value ? 'active' : ''}`}
                        style={{ background: c.value }}
                        onClick={() => setRegAccent(c.value)}
                        title={c.name}
                      />
                    ))}
                  </div>
                </div>
                <div className="form-field">
                  <span>Board Theme</span>
                  <div className="segmented-pills">
                    <button
                      type="button"
                      className={regTheme === 'dark' ? 'active' : ''}
                      onClick={() => setRegTheme('dark')}
                    >
                      Dark Slate
                    </button>
                    <button
                      type="button"
                      className={regTheme === 'light' ? 'active' : ''}
                      onClick={() => setRegTheme('light')}
                    >
                      Light Whiteboard
                    </button>
                  </div>
                </div>

                {authError && <div className="error-banner">{authError}</div>}

                <button type="submit" className="btn btn-primary btn-lg" disabled={authBusy}>
                  {authBusy ? 'Creating...' : 'Create Teacher Profile'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ==================== LOGGED-IN TEACHER DASHBOARD ====================
  return (
    <div
      className={`mobile-portal-shell theme-${me.boardTheme}`}
      style={{ '--accent': me.accentColor } as React.CSSProperties}
    >
      {/* Top Bar styled in this Teacher's Accent */}
      <div className="mobile-top-bar">
        <div className="mobile-brand">
          <img
            src={me.boardTheme === 'dark' ? '/ecx-logo-dark.png' : '/ecx-logo.png'}
            alt="ECX"
            className="ecx-mini-logo"
          />
          <span className="teacher-color-dot" style={{ background: me.accentColor }} />
          <div>
            <strong>{me.name}</strong>
            <div className="mobile-brand-sub">{me.subject}</div>
          </div>
        </div>
        <div className="mobile-top-actions">
          <button type="button" className="btn btn-sm btn-secondary" onClick={onGoToSmartPanel}>
            <Monitor size={15} />
            <span>Go to Panel</span>
          </button>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => {
              setMe(null);
              setToken('');
              setUnlockInfo(null);
            }}
          >
            <LogOut size={15} />
          </button>
        </div>
      </div>

      {statusToast && (
        <div className="mobile-toast">
          <Check size={15} />
          <span>{statusToast}</span>
        </div>
      )}

      {/* Active Unique Unlock Code Banner */}
      {unlockInfo && (
        <div className="unlock-code-spotlight">
          <div className="unlock-spotlight-head">
            <ShieldCheck size={18} />
            <span>ONE-TIME SMART PANEL UNLOCK CODE</span>
          </div>
          <div className="unlock-digits-big">
            {unlockInfo.code.slice(0, 3)} {unlockInfo.code.slice(3)}
          </div>
          <div className="unlock-spotlight-meta">
            <span>Lesson: <strong>{unlockInfo.deckTitle}</strong></span>
            <span>Expires in <strong>{secondsLeft}s</strong> &bull; Burns after 1 use</span>
          </div>
          <div className="unlock-spotlight-actions">
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => setUnlockInfo(null)}
            >
              Hide
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => {
                const targetDeck = decks.find((d) => d.title === unlockInfo.deckTitle) || decks[0];
                if (targetDeck) handleGenerateCode(targetDeck.id);
              }}
            >
              <RefreshCw size={14} />
              <span>New Code</span>
            </button>
          </div>
        </div>
      )}

      {/* Portal Tabs */}
      <div className="mobile-portal-tabs">
        <button
          type="button"
          className={activeTab === 'decks' ? 'active' : ''}
          onClick={() => setActiveTab('decks')}
        >
          <BookOpen size={16} />
          <span>My Lessons ({decks.length})</span>
        </button>
        <button
          type="button"
          className={activeTab === 'interface' ? 'active' : ''}
          onClick={() => setActiveTab('interface')}
        >
          <Palette size={16} />
          <span>My Smart Panel Interface</span>
        </button>
      </div>

      <div className="mobile-portal-content">
        {activeTab === 'decks' ? (
          <div className="mobile-decks-section">
            <div className="mobile-section-head">
              <div>
                <h2>Prepared Lesson Decks</h2>
                <p>Add questions &amp; PDFs from home, then generate a unique code when you reach coaching.</p>
              </div>
              <button type="button" className="btn btn-primary" onClick={handleCreateDeck}>
                <Plus size={16} />
                <span>New Lesson</span>
              </button>
            </div>

            <div className="mobile-decks-grid">
              {decks.map((deck) => (
                <div key={deck.id} className="mobile-deck-card">
                  <div className="mobile-deck-top">
                    <div>
                      <h3>{deck.title}</h3>
                      <span>{deck.questions.length} questions</span>
                    </div>
                    {decks.length > 1 && (
                      <button
                        type="button"
                        className="slice-del-btn"
                        title="Delete Deck"
                        onClick={() => handleDeleteDeck(deck.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>

                  <div className="mobile-deck-actions">
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={() => {
                        setEditingDeckId(deck.id);
                        setPdfModalOpen(true);
                      }}
                    >
                      <FileText size={15} />
                      <span>PDF Studio</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={() => {
                        setEditingDeckId(deck.id);
                        setEditorModalOpen(true);
                      }}
                    >
                      <Edit3 size={15} />
                      <span>Edit Questions</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary unlock-gen-btn"
                      onClick={() => handleGenerateCode(deck.id)}
                    >
                      <KeyRound size={15} />
                      <span>Generate Unlock Code</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="mobile-interface-card">
            <h2>Customize Your Smart Panel Look</h2>
            <p className="mobile-sub">
              Whenever <strong>{me.name}</strong> unlocks the coaching Smart Panel, the board automatically switches to these colors, theme, and layout.
            </p>

            <div className="form-grid">
              <label className="form-field">
                <span>Display Name</span>
                <input
                  type="text"
                  value={me.name}
                  onChange={(e) => setMe({ ...me, name: e.target.value })}
                />
              </label>

              <label className="form-field">
                <span>Subject</span>
                <input
                  type="text"
                  value={me.subject}
                  onChange={(e) => setMe({ ...me, subject: e.target.value })}
                />
              </label>

              <label className="form-field full-width">
                <span>Classroom Greeting Banner</span>
                <input
                  type="text"
                  value={me.greeting}
                  onChange={(e) => setMe({ ...me, greeting: e.target.value })}
                />
              </label>
            </div>

            <div className="form-field">
              <span>Accent Color</span>
              <div className="accent-swatch-row">
                {ACCENT_OPTIONS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    className={`accent-swatch-btn ${me.accentColor === c.value ? 'active' : ''}`}
                    style={{ background: c.value }}
                    onClick={() => setMe({ ...me, accentColor: c.value })}
                    title={c.name}
                  />
                ))}
              </div>
            </div>

            <div className="form-grid">
              <div className="form-field">
                <span>Board Theme</span>
                <div className="segmented-pills">
                  <button
                    type="button"
                    className={me.boardTheme === 'dark' ? 'active' : ''}
                    onClick={() => setMe({ ...me, boardTheme: 'dark' })}
                  >
                    Dark Slate
                  </button>
                  <button
                    type="button"
                    className={me.boardTheme === 'light' ? 'active' : ''}
                    onClick={() => setMe({ ...me, boardTheme: 'light' })}
                  >
                    Light Board
                  </button>
                </div>
              </div>

              <div className="form-field">
                <span>Default View</span>
                <select
                  value={me.defaultLayout}
                  onChange={(e) =>
                    setMe({ ...me, defaultLayout: e.target.value as BoardLayout })
                  }
                >
                  <option value="split">Split Solve</option>
                  <option value="annotate">Draw Over Q</option>
                  <option value="question">Focus Q</option>
                  <option value="whiteboard">Whiteboard Only</option>
                </select>
              </div>

              <div className="form-field">
                <span>Default Whiteboard Pattern</span>
                <select
                  value={me.canvasBg}
                  onChange={(e) =>
                    setMe({ ...me, canvasBg: e.target.value as CanvasBackground })
                  }
                >
                  <option value="grid">Math Grid</option>
                  <option value="dots">Dot Grid</option>
                  <option value="ruled">Ruled Lines</option>
                  <option value="blank">Blank</option>
                </select>
              </div>
            </div>

            <button type="button" className="btn btn-primary btn-lg" onClick={handleSaveInterface}>
              <Check size={18} />
              <span>Save My Custom Interface</span>
            </button>
          </div>
        )}
      </div>

      {/* Reuse PDF Studio & Master Editor directly inside Teacher Mobile Portal! */}
      {editingDeck && (
        <>
          <PdfStudioModal
            isOpen={pdfModalOpen}
            onClose={() => setPdfModalOpen(false)}
            existingCount={editingDeck.questions.length}
            currentQuestion={editingDeck.questions[0] || null}
            onAddQuestion={(newQ) => {
              const updated: TeacherDeck = {
                ...editingDeck,
                questions: [...editingDeck.questions, newQ],
              };
              handlePersistDeck(updated);
            }}
            onAddMultipleQuestions={(newQs) => {
              const updated: TeacherDeck = {
                ...editingDeck,
                questions: [...editingDeck.questions, ...newQs],
              };
              handlePersistDeck(updated);
            }}
            onAttachImageToCurrent={(target, dataUrl) => {
              const first = editingDeck.questions[0];
              if (!first) return;
              const updated: TeacherDeck = {
                ...editingDeck,
                questions: editingDeck.questions.map((q, idx) =>
                  idx === 0
                    ? target === 'question'
                      ? { ...q, imageDataUrl: dataUrl }
                      : { ...q, solutionImageDataUrl: dataUrl }
                    : q
                ),
              };
              handlePersistDeck(updated);
            }}
          />

          <QuestionEditorModal
            isOpen={editorModalOpen}
            onClose={() => setEditorModalOpen(false)}
            deckTitle={editingDeck.title}
            onChangeDeckTitle={(title) => {
              handlePersistDeck({ ...editingDeck, title });
            }}
            questions={editingDeck.questions}
            activeIndex={0}
            onSelectQuestionIndex={() => {}}
            onUpdateQuestions={(nextQs: Question[]) => {
              handlePersistDeck({ ...editingDeck, questions: nextQs });
            }}
            onOpenPdfStudio={() => {
              setEditorModalOpen(false);
              setPdfModalOpen(true);
            }}
            onResetDemo={() => {}}
          />
        </>
      )}
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Edit3,
  Sliders,
  Maximize2,
  Minimize2,
  Sun,
  Moon,
  Lightbulb,
  CheckCircle2,
  XCircle,
  ArrowRight,
  Columns,
  PenTool,
  LayoutTemplate,
  Monitor,
  Unlock,
  RotateCcw,
  Trophy,
  Sparkles,
  Award,
  Delete,
  Expand,
  X,
  GripVertical,
  Lock,
  CloudUpload,
  UserCheck,
  Trash2,
  FileDown,
} from 'lucide-react';
import {
  BoardLayout,
  Question,
  QuestionAttempt,
  RemotePanelState,
  SessionSettings,
  TeacherDeck,
  TeacherProfile,
  UnlockedSession,
} from './types';
import {
  DEFAULT_DECK_TITLE,
  DEFAULT_QUESTIONS,
  DEFAULT_SETTINGS,
} from './data/defaultDeck';
import { pollPanelSync, reportSmartPanelState, saveTeacherDeck } from './utils/api';
import {
  playCorrectChime,
  playTickSound,
  playTimeUpBuzzer,
  playWrongSound,
} from './utils/sound';
import { PressureTimer } from './components/PressureTimer';
import { WhiteboardCanvas } from './components/WhiteboardCanvas';
import { MathText } from './components/MathText';
import { createWhiteboardStore } from './utils/whiteboardStore';
import { exportClassNotesPdf } from './utils/notesPdfExport';
import { PdfStudioModal } from './components/PdfStudioModal';
import { QuestionEditorModal } from './components/QuestionEditorModal';
import { SettingsModal } from './components/SettingsModal';
import { PanelLockScreen } from './components/PanelLockScreen';
import { MobileTeacherPortal } from './components/MobileTeacherPortal';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(56, 189, 248, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const STORAGE_KEY = 'smartpanel_studio_v2';

interface SavedState {
  deckTitle: string;
  questions: Question[];
  settings: SessionSettings;
  score: number;
}

function loadSavedState(): SavedState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedState> & { scoreA?: number };
    if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) return null;
    return {
      deckTitle: parsed.deckTitle || DEFAULT_DECK_TITLE,
      questions: parsed.questions,
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
      score:
        typeof parsed.score === 'number'
          ? parsed.score
          : typeof parsed.scoreA === 'number'
            ? parsed.scoreA
            : 0,
    };
  } catch {
    return null;
  }
}

function normalizeAnswer(val: string): string {
  return val.trim().toLowerCase().replace(/\s+/g, '');
}

export function App() {
  const [viewMode, setViewMode] = useState<'panel' | 'mobile'>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('mode') === 'mobile' ? 'mobile' : 'panel';
  });

  // Panel stays locked until teacher enters a unique 6-digit one-time code from their Mobile Website
  const [panelToken, setPanelToken] = useState<string>('');
  const [activeTeacher, setActiveTeacher] = useState<TeacherProfile | null>(null);
  const [activeDeckId, setActiveDeckId] = useState<string>('deck-live');
  const [syncNotice, setSyncNotice] = useState<string>('');
  const syncVersionRef = useRef<number>(0);

  const initial = useMemo(() => loadSavedState(), []);

  const [deckTitle, setDeckTitle] = useState<string>(initial?.deckTitle || DEFAULT_DECK_TITLE);
  const [questions, setQuestions] = useState<Question[]>(initial?.questions || DEFAULT_QUESTIONS);
  const [settings, setSettings] = useState<SessionSettings>(initial?.settings || DEFAULT_SETTINGS);
  const [currentIndex, setCurrentIndex] = useState<number>(0);

  const [score, setScore] = useState<number>(initial?.score || 0);

  const [attempts, setAttempts] = useState<Record<string, QuestionAttempt>>({});
  const [draftAnswer, setDraftAnswer] = useState<string>('');
  const [hintOpen, setHintOpen] = useState<boolean>(false);
  const [showTouchPad, setShowTouchPad] = useState<boolean>(false);
  const [imageFitMode, setImageFitMode] = useState<'contain' | 'width'>('contain');
  const [expandedImageOpen, setExpandedImageOpen] = useState<boolean>(false);
  const [teacherOverrideUnlock, setTeacherOverrideUnlock] = useState<boolean>(false);

  // Draggable Split Pane Width (%)
  const [splitPercent, setSplitPercent] = useState<number>(50);
  const stageRef = useRef<HTMLElement>(null);
  const isResizingSplitRef = useRef<boolean>(false);

  // Timer state
  const currentQuestion = questions[Math.min(currentIndex, questions.length - 1)] || questions[0];
  const [totalTimerSeconds, setTotalTimerSeconds] = useState<number>(currentQuestion.timerSeconds);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(currentQuestion.timerSeconds);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);
  const [isTimeUp, setIsTimeUp] = useState<boolean>(false);

  // UI & Modals
  const [pdfModalOpen, setPdfModalOpen] = useState<boolean>(false);
  const [editorModalOpen, setEditorModalOpen] = useState<boolean>(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState<boolean>(false);
  const [jumpMenuOpen, setJumpMenuOpen] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [clearBoardSignal, setClearBoardSignal] = useState<number>(0);
  const [showAnswerBurst, setShowAnswerBurst] = useState<'correct' | 'wrong' | null>(null);
  const [exportingNotes, setExportingNotes] = useState<boolean>(false);
  const boardStoreRef = useRef(createWhiteboardStore());

  const prevQuestionIdRef = useRef<string>(currentQuestion.id);

  // Persist to localStorage safely
  useEffect(() => {
    try {
      const data: SavedState = {
        deckTitle,
        questions,
        settings,
        score,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Ignore quota exceeded
    }
  }, [deckTitle, questions, settings, score]);

  const loadQuestionState = useCallback(
    (q: Question, autoStart: boolean) => {
      const existing = attempts[q.id];
      setDraftAnswer(existing?.selectedAnswer || '');
      setHintOpen(existing?.hintRevealed || false);
      setTeacherOverrideUnlock(false);
      setExpandedImageOpen(false);
      setShowAnswerBurst(null);
      setTotalTimerSeconds(q.timerSeconds);
      setRemainingSeconds(q.timerSeconds);
      setIsTimeUp(false);
      setTimerRunning(existing?.status === 'checked' ? false : autoStart);
    },
    [attempts]
  );

  useEffect(() => {
    if (prevQuestionIdRef.current !== currentQuestion.id) {
      prevQuestionIdRef.current = currentQuestion.id;
      loadQuestionState(currentQuestion, settings.autoStartTimerOnNext);
    }
  }, [currentQuestion, loadQuestionState, settings.autoStartTimerOnNext]);

  // Countdown tick effect
  useEffect(() => {
    if (!timerRunning || isTimeUp) return;
    const interval = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          setIsTimeUp(true);
          if (settings.soundEffects) {
            playTimeUpBuzzer();
          }
          return 0;
        }
        const next = prev - 1;
        if (settings.soundEffects && settings.pressureTickSound && next <= 10) {
          playTickSound(next <= 5);
        }
        return next;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [timerRunning, isTimeUp, settings.soundEffects, settings.pressureTickSound]);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Split resizer pointer handlers
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (!isResizingSplitRef.current || !stageRef.current) return;
      const rect = stageRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setSplitPercent(Math.max(28, Math.min(74, pct)));
    };
    const onPointerUp = () => {
      isResizingSplitRef.current = false;
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const updateSettings = (patch: Partial<SessionSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  const goToQuestion = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(questions.length - 1, idx));
      if (settings.clearBoardOnNext && clamped !== currentIndex) {
        setClearBoardSignal((s) => s + 1);
      }
      setCurrentIndex(clamped);
      setJumpMenuOpen(false);
    },
    [questions.length, settings.clearBoardOnNext, currentIndex]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && expandedImageOpen) {
        setExpandedImageOpen(false);
        return;
      }
      if (pdfModalOpen || editorModalOpen || settingsModalOpen || expandedImageOpen) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (isTimeUp) return;
        setTimerRunning((r) => !r);
      } else if (e.key === 'ArrowRight') {
        goToQuestion(currentIndex + 1);
      } else if (e.key === 'ArrowLeft') {
        goToQuestion(currentIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    pdfModalOpen,
    editorModalOpen,
    settingsModalOpen,
    expandedImageOpen,
    isTimeUp,
    currentIndex,
    goToQuestion,
  ]);

  const currentAttempt = attempts[currentQuestion.id];
  const isChecked = currentAttempt?.status === 'checked';
  const inputLocked =
    isChecked || (isTimeUp && settings.lockOnTimeUp && !teacherOverrideUnlock);

  const handleCheckAnswer = (manualResult?: boolean) => {
    setTimerRunning(false);
    const timeUsed =
      currentAttempt?.status === 'checked'
        ? currentAttempt.timeUsedSeconds
        : Math.max(0, totalTimerSeconds - remainingSeconds);

    let isCorrect: boolean | null = null;
    if (typeof manualResult === 'boolean') {
      isCorrect = manualResult;
    } else if (
      draftAnswer.trim() !== '' &&
      currentQuestion.correctAnswer.trim() !== ''
    ) {
      isCorrect =
        normalizeAnswer(draftAnswer) === normalizeAnswer(currentQuestion.correctAnswer);
    }

    const awarded = isCorrect === true ? currentQuestion.points : 0;

    const prevAwarded = currentAttempt?.awardedPoints || 0;
    const netDelta = awarded - prevAwarded;
    if (netDelta !== 0) {
      setScore((s) => Math.max(0, s + netDelta));
    }

    setAttempts((prev) => ({
      ...prev,
      [currentQuestion.id]: {
        selectedAnswer: draftAnswer,
        status: 'checked',
        isCorrect,
        timeUsedSeconds: timeUsed,
        awardedPoints: awarded,
        hintRevealed: hintOpen,
      },
    }));

    if (isCorrect === true) {
      setShowAnswerBurst('correct');
      if (settings.soundEffects) playCorrectChime();
    } else if (isCorrect === false) {
      setShowAnswerBurst('wrong');
      if (settings.soundEffects) playWrongSound();
    }
  };

  const handleResetQuestionAttempt = () => {
    const prevAwarded = currentAttempt?.awardedPoints || 0;
    if (prevAwarded > 0) {
      setScore((s) => Math.max(0, s - prevAwarded));
    }
    setAttempts((prev) => {
      const next = { ...prev };
      delete next[currentQuestion.id];
      return next;
    });
    setDraftAnswer('');
    setShowAnswerBurst(null);
    setTeacherOverrideUnlock(false);
    setTotalTimerSeconds(currentQuestion.timerSeconds);
    setRemainingSeconds(currentQuestion.timerSeconds);
    setIsTimeUp(false);
    setTimerRunning(false);
  };

  const handleAdjustTimer = (delta: number) => {
    setRemainingSeconds((prev) => {
      const next = Math.max(0, prev + delta);
      if (next > 0) {
        setIsTimeUp(false);
        setTotalTimerSeconds((t) => Math.max(t, next));
      } else {
        setIsTimeUp(true);
        setTimerRunning(false);
      }
      return next;
    });
  };

  const handleResetTimer = () => {
    setTimerRunning(false);
    setIsTimeUp(false);
    setTotalTimerSeconds(currentQuestion.timerSeconds);
    setRemainingSeconds(currentQuestion.timerSeconds);
  };

  const deckTitleRef = useRef<string>(deckTitle);
  const questionsRef = useRef<Question[]>(questions);
  deckTitleRef.current = deckTitle;
  questionsRef.current = questions;
  const activeDeckIdRef = useRef<string>(activeDeckId);
  activeDeckIdRef.current = activeDeckId;
  const panelTokenRef = useRef<string>(panelToken);
  panelTokenRef.current = panelToken;
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingSavesRef = useRef<number>(0);

  const persistActiveDeck = useCallback(
    (nextTitle: string, nextQuestions: Question[], successLabel = 'Saved & synced!') => {
      const token = panelTokenRef.current;
      const deckId = activeDeckIdRef.current;
      if (!token || !deckId || nextQuestions.length === 0) return;

      pendingSavesRef.current += 1;
      saveQueueRef.current = saveQueueRef.current
        .catch(() => {})
        .then(async () => {
          try {
            const res = await saveTeacherDeck(token, {
              id: deckId,
              title: nextTitle,
              updatedAt: Date.now(),
              questions: nextQuestions,
            });
            if (typeof res.version === 'number') {
              syncVersionRef.current = Math.max(syncVersionRef.current, res.version);
            }
            setSyncNotice(successLabel);
            setTimeout(() => setSyncNotice(''), 2200);
          } catch {
            setSyncNotice('Could not sync');
            setTimeout(() => setSyncNotice(''), 2500);
          } finally {
            pendingSavesRef.current = Math.max(0, pendingSavesRef.current - 1);
          }
        });
    },
    []
  );

  const handleAddPdfQuestion = (newQ: Question, jumpToIt = false) => {
    const next = [...questionsRef.current, newQ];
    questionsRef.current = next;
    setQuestions(next);
    if (jumpToIt) {
      setTimeout(() => setCurrentIndex(next.length - 1), 0);
    }
    persistActiveDeck(deckTitleRef.current, next, 'Question added & synced!');
  };

  const handleAddMultiplePdfQuestions = (newQs: Question[]) => {
    if (newQs.length === 0) return;
    const startNewIdx = questionsRef.current.length;
    const next = [...questionsRef.current, ...newQs];
    questionsRef.current = next;
    setQuestions(next);
    setTimeout(() => setCurrentIndex(startNewIdx), 0);
    persistActiveDeck(deckTitleRef.current, next, `${newQs.length} questions synced!`);
  };

  const handleAttachImageToCurrent = (target: 'question' | 'solution', dataUrl: string) => {
    const next = questionsRef.current.map((q, idx) =>
      idx === currentIndex
        ? target === 'question'
          ? { ...q, imageDataUrl: dataUrl }
          : { ...q, solutionImageDataUrl: dataUrl }
        : q
    );
    questionsRef.current = next;
    setQuestions(next);
    persistActiveDeck(deckTitleRef.current, next, 'Image attached & synced!');
  };

  const handleDeleteCurrentQuestion = () => {
    if (questionsRef.current.length <= 1) return;
    const removeIdx = Math.min(currentIndex, questionsRef.current.length - 1);
    const next = questionsRef.current.filter((_, idx) => idx !== removeIdx);
    questionsRef.current = next;
    setQuestions(next);
    setCurrentIndex(Math.min(removeIdx, next.length - 1));
    persistActiveDeck(deckTitleRef.current, next, 'Question deleted & synced!');
  };

  const handleResetDemo = () => {
    deckTitleRef.current = DEFAULT_DECK_TITLE;
    questionsRef.current = DEFAULT_QUESTIONS;
    setDeckTitle(DEFAULT_DECK_TITLE);
    setQuestions(DEFAULT_QUESTIONS);
    persistActiveDeck(DEFAULT_DECK_TITLE, DEFAULT_QUESTIONS, 'Demo restored & synced!');
    setAttempts({});
    setScore(0);
    setCurrentIndex(0);
    setClearBoardSignal((s) => s + 1);
    loadQuestionState(DEFAULT_QUESTIONS[0], false);
  };

  const handleResetSessionProgress = () => {
    setAttempts({});
    setScore(0);
    setClearBoardSignal((s) => s + 1);
    loadQuestionState(currentQuestion, false);
  };

  const switchViewMode = (mode: 'panel' | 'mobile') => {
    setViewMode(mode);
    const url = new URL(window.location.href);
    if (mode === 'mobile') url.searchParams.set('mode', 'mobile');
    else url.searchParams.delete('mode');
    window.history.replaceState({}, '', url.toString());
  };

  const handlePanelUnlocked = (session: UnlockedSession) => {
    setPanelToken(session.panelToken);
    setActiveTeacher(session.teacher);
    setActiveDeckId(session.deck.id);
    syncVersionRef.current = session.version || Date.now();
    lastRemoteSeqRef.current = session.remote?.commandSeq || 0;
    setDeckTitle(session.deck.title);
    const qs = session.deck.questions.length > 0 ? session.deck.questions : DEFAULT_QUESTIONS;
    setQuestions(qs);
    setAttempts({});
    setScore(0);
    setCurrentIndex(0);
    setClearBoardSignal((s) => s + 1);
    setSettings((prev) => ({
      ...prev,
      boardTheme: session.teacher.boardTheme,
      layout: session.teacher.defaultLayout,
      canvasBg: session.teacher.canvasBg,
    }));
    loadQuestionState(qs[0], false);
  };

  const lastRemoteSeqRef = useRef<number>(0);
  const remoteHandlerRef = useRef<
    (remote: RemotePanelState, remoteDeck?: TeacherDeck | null) => void
  >(() => {});

  remoteHandlerRef.current = (remote: RemotePanelState, remoteDeck?: TeacherDeck | null) => {
    if (!remote || !remote.commandSeq || remote.commandSeq <= lastRemoteSeqRef.current) return;
    lastRemoteSeqRef.current = remote.commandSeq;

    if (remoteDeck && remoteDeck.id !== activeDeckIdRef.current && remoteDeck.questions.length > 0) {
      setActiveDeckId(remoteDeck.id);
      setDeckTitle(remoteDeck.title);
      setQuestions(remoteDeck.questions);
      questionsRef.current = remoteDeck.questions;
      const clamped = Math.max(0, Math.min(remoteDeck.questions.length - 1, remote.questionIndex));
      setCurrentIndex(clamped);
      setClearBoardSignal((s) => s + 1);
      loadQuestionState(remoteDeck.questions[clamped], false);
      setSyncNotice(`Office Remote: ${remoteDeck.title} (Q${clamped + 1})`);
      setTimeout(() => setSyncNotice(''), 2400);
      return;
    }

    switch (remote.command) {
      case 'prev':
      case 'next':
      case 'jump': {
        const clamped = Math.max(
          0,
          Math.min(questionsRef.current.length - 1, Number(remote.questionIndex) || 0)
        );
        if (clamped !== currentIndex) {
          goToQuestion(clamped);
        }
        setSyncNotice(`Office Remote: Question ${clamped + 1}`);
        setTimeout(() => setSyncNotice(''), 2000);
        break;
      }
      case 'timer_toggle':
        if (isTimeUp) {
          handleResetTimer();
          setTimerRunning(true);
        } else {
          setTimerRunning((r) => !r);
        }
        break;
      case 'timer_reset':
        handleResetTimer();
        break;
      case 'timer_add':
        handleAdjustTimer(15);
        break;
      case 'reveal_answer':
        handleCheckAnswer();
        break;
      case 'lock_panel':
        handleLockPanel();
        break;
      default:
        break;
    }
  };

  // Report Smart Panel state back to Teacher's Mobile / Office Remote Portal
  useEffect(() => {
    if (!panelToken || !activeTeacher) return;
    const t = window.setTimeout(() => {
      reportSmartPanelState(panelToken, {
        deckId: activeDeckId,
        deckTitle,
        questionIndex: currentIndex,
        totalQuestions: questions.length,
        timerRunning,
        isChecked,
        panelUnlocked: true,
      }).catch(() => {});
    }, 120);
    return () => window.clearTimeout(t);
  }, [
    panelToken,
    activeTeacher,
    activeDeckId,
    deckTitle,
    currentIndex,
    questions.length,
    timerRunning,
    isChecked,
  ]);

  // Real-Time Live Sync (SSE + 3s poll fallback) between Phone Mobile Portal and Unlocked Smart Panel
  const applyRemoteDeck = useCallback(
    (remoteDeck: TeacherDeck, forceSwitch = false) => {
      if (!remoteDeck || !Array.isArray(remoteDeck.questions) || remoteDeck.questions.length === 0) {
        return;
      }
      setActiveDeckId(remoteDeck.id);
      setDeckTitle(remoteDeck.title);
      setQuestions(remoteDeck.questions);
      if (forceSwitch) {
        setCurrentIndex(0);
        setClearBoardSignal((s) => s + 1);
        loadQuestionState(remoteDeck.questions[0], false);
      } else {
        setCurrentIndex((idx) => Math.min(idx, remoteDeck.questions.length - 1));
      }
      setSyncNotice('Live Synced from Phone');
      setTimeout(() => setSyncNotice(''), 2500);
    },
    [loadQuestionState]
  );

  useEffect(() => {
    if (!panelToken || !activeTeacher) return;

    let es: EventSource | null = null;
    try {
      es = new EventSource(`/api/events?token=${encodeURIComponent(panelToken)}`);
      es.addEventListener('deck_updated', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as {
            version?: number;
            deck?: TeacherDeck;
          };
          if (data.version && data.version <= syncVersionRef.current) return;
          if (pendingSavesRef.current > 0 && data.deck?.id === activeDeckId) return;
          if (data.version) syncVersionRef.current = data.version;
          if (data.deck && data.deck.id === activeDeckId) {
            applyRemoteDeck(data.deck, false);
          }
        } catch {
          // Ignore malformed event
        }
      });
      es.addEventListener('force_deck', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as {
            version?: number;
            deck?: TeacherDeck;
            remote?: RemotePanelState;
          };
          if (data.version) syncVersionRef.current = data.version;
          if (data.remote?.commandSeq) {
            lastRemoteSeqRef.current = Math.max(lastRemoteSeqRef.current, data.remote.commandSeq);
          }
          if (data.deck) {
            applyRemoteDeck(data.deck, true);
          }
        } catch {
          // Ignore malformed event
        }
      });
      es.addEventListener('remote_command', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as {
            version?: number;
            remote?: RemotePanelState;
            deck?: TeacherDeck;
          };
          if (data.version) syncVersionRef.current = data.version;
          if (data.remote) {
            remoteHandlerRef.current(data.remote, data.deck);
          }
        } catch {
          // Ignore malformed event
        }
      });
      es.addEventListener('profile_updated', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as {
            version?: number;
            teacher?: TeacherProfile;
          };
          if (data.version) syncVersionRef.current = data.version;
          if (data.teacher) {
            setActiveTeacher(data.teacher);
            setSettings((prev) => ({
              ...prev,
              boardTheme: data.teacher!.boardTheme,
              layout: data.teacher!.defaultLayout,
              canvasBg: data.teacher!.canvasBg,
            }));
          }
        } catch {
          // Ignore malformed event
        }
      });
    } catch {
      // Fallback polling below handles environments without SSE
    }

    const pollId = window.setInterval(async () => {
      try {
        if (pendingSavesRef.current > 0) return;
        const res = await pollPanelSync(panelToken, activeDeckId, syncVersionRef.current);
        if (res.changed) {
          syncVersionRef.current = res.version;
          if (res.teacher) setActiveTeacher(res.teacher);
          if (res.remote && res.remote.commandSeq > lastRemoteSeqRef.current) {
            remoteHandlerRef.current(res.remote, res.deck);
          } else if (res.deck) {
            applyRemoteDeck(res.deck, res.deck.id !== activeDeckId);
          }
        }
      } catch {
        // Ignore transient offline errors
      }
    }, 3500);

    return () => {
      es?.close();
      window.clearInterval(pollId);
    };
  }, [panelToken, activeTeacher, activeDeckId, applyRemoteDeck]);

  const handleLockPanel = () => {
    if (panelToken) {
      reportSmartPanelState(panelToken, {
        deckId: activeDeckId,
        deckTitle,
        questionIndex: currentIndex,
        totalQuestions: questions.length,
        timerRunning: false,
        isChecked,
        panelUnlocked: false,
      }).catch(() => {});
    }
    setTimerRunning(false);
    setActiveTeacher(null);
    setPanelToken('');
    setAttempts({});
    setScore(0);
    setPdfModalOpen(false);
    setEditorModalOpen(false);
    setSettingsModalOpen(false);
  };

  const handleSyncDeckBack = async () => {
    persistActiveDeck(deckTitleRef.current, questionsRef.current, 'Saved to Teacher Profile!');
  };

  const handleExportNotesPdf = async () => {
    if (!activeTeacher || exportingNotes) return;
    setExportingNotes(true);
    try {
      await exportClassNotesPdf({
        deckTitle: deckTitleRef.current,
        teacherName: activeTeacher.name,
        questions: questionsRef.current,
        theme: settings.boardTheme,
        background: settings.canvasBg,
        store: boardStoreRef.current,
      });
      setSyncNotice('Class Notes PDF exported!');
      setTimeout(() => setSyncNotice(''), 2500);
    } catch {
      setSyncNotice('Could not export PDF');
      setTimeout(() => setSyncNotice(''), 2500);
    } finally {
      setExportingNotes(false);
    }
  };

  if (viewMode === 'mobile') {
    return <MobileTeacherPortal onGoToSmartPanel={() => switchViewMode('panel')} />;
  }

  if (!activeTeacher) {
    return (
      <PanelLockScreen
        onUnlocked={handlePanelUnlocked}
        onOpenMobilePortal={() => switchViewMode('mobile')}
      />
    );
  }

  const timerRatio = totalTimerSeconds > 0 ? remainingSeconds / totalTimerSeconds : 0;
  const urgencyClass = isTimeUp
    ? 'urgency-timeup'
    : remainingSeconds <= 10 && remainingSeconds > 0
      ? 'urgency-critical'
      : timerRatio <= 0.4
        ? 'urgency-warning'
        : 'urgency-calm';

  const layoutClass = `layout-${settings.layout}`;

  const teacherThemeVars = {
    '--accent': activeTeacher.accentColor,
    '--accent-soft': hexToRgba(activeTeacher.accentColor, 0.16),
  } as React.CSSProperties;

  return (
    <div
      className={`app-shell theme-${settings.boardTheme} ${urgencyClass}`}
      style={teacherThemeVars}
    >
      {/* Full-Width Top Pressure Progress Line */}
      <div className="top-urgency-track">
        <div
          className="top-urgency-fill"
          style={{ width: `${Math.max(0, Math.min(100, timerRatio * 100))}%` }}
        />
      </div>

      {/* Main Smart Panel Header */}
      <header className="top-bar">
        <div className="top-left">
          <div className="brand-pill" onClick={() => setEditorModalOpen(true)} title="Empirical ConceptX — Click to edit lesson">
            <img
              src={settings.boardTheme === 'dark' ? '/ecx-logo-dark.png' : '/ecx-logo.png'}
              alt="Empirical ConceptX ECX"
              className="ecx-header-logo"
            />
            <span className="brand-sep" />
            <span className="deck-sub">{deckTitle}</span>
          </div>

          <div className="q-nav-group">
            <button
              type="button"
              className="nav-arrow-btn"
              disabled={currentIndex <= 0}
              onClick={() => goToQuestion(currentIndex - 1)}
              title="Previous Question (Left Arrow)"
            >
              <ChevronLeft size={20} />
            </button>

            <div className="q-jump-wrapper">
              <button
                type="button"
                className="q-counter-pill"
                onClick={() => setJumpMenuOpen((o) => !o)}
              >
                <span>
                  Q <strong>{currentIndex + 1}</strong> / {questions.length}
                </span>
              </button>

              {jumpMenuOpen && (
                <div className="q-jump-popover">
                  <div className="q-jump-head">
                    <span>Jump to Question</span>
                    <button type="button" onClick={() => setJumpMenuOpen(false)}>Close</button>
                  </div>
                  <div className="q-jump-grid">
                    {questions.map((q, idx) => {
                      const att = attempts[q.id];
                      const statusCls =
                        att?.isCorrect === true
                          ? 'done-ok'
                          : att?.isCorrect === false
                            ? 'done-bad'
                            : att?.status === 'checked'
                              ? 'done-neutral'
                              : '';
                      return (
                        <button
                          key={q.id}
                          type="button"
                          className={`q-jump-cell ${idx === currentIndex ? 'current' : ''} ${statusCls}`}
                          onClick={() => goToQuestion(idx)}
                          title={q.title}
                        >
                          Q{idx + 1}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              className="nav-arrow-btn"
              disabled={currentIndex >= questions.length - 1}
              onClick={() => goToQuestion(currentIndex + 1)}
              title="Next Question (Right Arrow)"
            >
              <ChevronRight size={20} />
            </button>
          </div>
        </div>

        <PressureTimer
          totalSeconds={totalTimerSeconds}
          remainingSeconds={remainingSeconds}
          isRunning={timerRunning}
          isTimeUp={isTimeUp}
          soundEnabled={settings.soundEffects}
          onToggleRun={() => {
            if (isTimeUp) {
              handleResetTimer();
              setTimerRunning(true);
            } else {
              setTimerRunning((r) => !r);
            }
          }}
          onReset={handleResetTimer}
          onAdjust={handleAdjustTimer}
          onToggleSound={() => updateSettings({ soundEffects: !settings.soundEffects })}
        />

        <div className="top-right">
          <div className="teacher-identity-pill" title={activeTeacher.greeting || activeTeacher.subject}>
            <UserCheck size={14} style={{ color: activeTeacher.accentColor }} />
            <span>{activeTeacher.name}</span>
          </div>

          <div className="scoreboard-pill" title="Session Score">
            <Trophy size={14} className="trophy-icon" />
            <span className="team-chip">
              <strong>{score}</strong>
            </span>
          </div>

          <button
            type="button"
            className="btn btn-accent top-action-btn"
            onClick={() => setPdfModalOpen(true)}
            title="Upload PDF & Snip Questions"
          >
            <FileText size={16} />
            <span>PDF</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary top-action-btn"
            onClick={() => setEditorModalOpen(true)}
            title="Edit Questions & Deck"
          >
            <Edit3 size={16} />
            <span>Edit</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary top-icon-btn"
            onClick={() => setSettingsModalOpen(true)}
            title="Teacher Control Center & Report"
          >
            <Sliders size={16} />
          </button>

          <button
            type="button"
            className="btn btn-danger top-action-btn"
            onClick={handleLockPanel}
            title="End Class & Lock Smart Panel"
          >
            <Lock size={15} />
            <span>Lock</span>
          </button>
        </div>
      </header>

      {syncNotice && <div className="sync-float-pill">{syncNotice}</div>}

      {/* Slim, Clean View Strip */}
      <div className="sub-toolbar">
        <div className="layout-switcher">
          {(
            [
              ['split', 'Split', Columns],
              ['annotate', 'Draw Over', PenTool],
              ['question', 'Question', LayoutTemplate],
              ['whiteboard', 'Board', Monitor],
            ] as [BoardLayout, string, React.FC<{ size?: number }>][]
          ).map(([mode, label, Icon]) => (
            <button
              key={mode}
              type="button"
              className={`layout-btn ${settings.layout === mode ? 'active' : ''}`}
              onClick={() => updateSettings({ layout: mode })}
            >
              <Icon size={14} />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="teacher-quick-overrides">
          {currentQuestion.hint && (
            <button
              type="button"
              className={`override-btn ${hintOpen ? 'active' : ''}`}
              onClick={() => setHintOpen((h) => !h)}
            >
              <Lightbulb size={14} />
              <span>{hintOpen ? 'Hide Hint' : 'Hint'}</span>
            </button>
          )}

          {isTimeUp && settings.lockOnTimeUp && !teacherOverrideUnlock && !isChecked && (
            <button
              type="button"
              className="override-btn warn"
              onClick={() => setTeacherOverrideUnlock(true)}
            >
              <Unlock size={14} />
              <span>Unlock Answer</span>
            </button>
          )}

          <button
            type="button"
            className="override-btn"
            onClick={handleSyncDeckBack}
            title="Save changes back to your Teacher Profile & Google Sheet"
          >
            <CloudUpload size={14} />
            <span>Save</span>
          </button>

          <button
            type="button"
            className="override-btn"
            disabled={exportingNotes}
            onClick={handleExportNotesPdf}
            title="Download all questions & your board derivation pages as a single Class Notes PDF"
          >
            <FileDown size={14} />
            <span>{exportingNotes ? 'Exporting...' : 'Notes PDF'}</span>
          </button>

          <button
            type="button"
            className="override-btn"
            onClick={() =>
              updateSettings({
                boardTheme: settings.boardTheme === 'dark' ? 'light' : 'dark',
              })
            }
            title="Toggle Dark / Light Board"
          >
            {settings.boardTheme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>

          <button
            type="button"
            className="override-btn"
            onClick={toggleFullscreen}
            title="Toggle Fullscreen"
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
        </div>
      </div>

      {/* Time's Up Banner */}
      {isTimeUp && !isChecked && (
        <div className="timeup-banner">
          <div className="timeup-banner-text">
            <strong>TIME&apos;S UP!</strong>
            <span>Pens down — ready to check the final answer?</span>
          </div>
          <div className="timeup-banner-actions">
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => {
                handleAdjustTimer(15);
                setTimerRunning(true);
              }}
            >
              +15s Grace Time
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => handleCheckAnswer()}
            >
              <CheckCircle2 size={16} />
              <span>Reveal & Check Answer</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Split / Layered Stage */}
      <main
        ref={stageRef}
        className={`panel-stage ${layoutClass}`}
        style={
          settings.layout === 'split'
            ? ({ '--split-left': `${splitPercent}%` } as React.CSSProperties)
            : undefined
        }
      >
        {settings.layout !== 'whiteboard' && (
          <section className="question-pane">
            <div className="question-content-wrap">
              <div className="question-card-header">
                <div className="q-badges">
                  <span className="q-badge-num">Question {currentIndex + 1}</span>
                  {currentQuestion.subject && (
                    <span className="q-badge-subject">{currentQuestion.subject}</span>
                  )}
                  <span className="q-badge-pts">
                    <Award size={13} /> {currentQuestion.points} pts
                  </span>
                  <button
                    type="button"
                    className="q-delete-btn"
                    onClick={handleDeleteCurrentQuestion}
                    disabled={questions.length <= 1}
                    title={
                      questions.length <= 1
                        ? 'At least 1 question must remain'
                        : 'Delete this question permanently'
                    }
                  >
                    <Trash2 size={13} />
                    <span>Delete Q</span>
                  </button>
                </div>
                <h1 className="q-title">
                  <MathText text={currentQuestion.title} />
                </h1>
              </div>

              <div className="question-body-scroll">
                {currentQuestion.prompt && (
                  <div className="q-prompt-text">
                    <MathText text={currentQuestion.prompt} />
                  </div>
                )}

                {currentQuestion.imageDataUrl && (
                  <div className="q-image-frame">
                    <div className="q-image-topbar">
                      <span className="q-image-label">PDF / Visual Question</span>
                      <div className="q-image-actions">
                        <div className="q-fit-pills">
                          <button
                            type="button"
                            className={imageFitMode === 'contain' ? 'active' : ''}
                            onClick={() => setImageFitMode('contain')}
                            title="Fit entire question neatly without scrolling"
                          >
                            Fit
                          </button>
                          <button
                            type="button"
                            className={imageFitMode === 'width' ? 'active' : ''}
                            onClick={() => setImageFitMode('width')}
                            title="Fill full column width"
                          >
                            Fill Width
                          </button>
                        </div>
                        <button
                          type="button"
                          className="q-expand-btn"
                          onClick={() => setExpandedImageOpen(true)}
                          title="Open Full-Screen Question View"
                        >
                          <Expand size={13} />
                          <span>Full View</span>
                        </button>
                      </div>
                    </div>
                    <div className={`q-image-stage mode-${imageFitMode}`}>
                      <img
                        src={currentQuestion.imageDataUrl}
                        alt={currentQuestion.title}
                      />
                    </div>
                  </div>
                )}

                {hintOpen && currentQuestion.hint && (
                  <div className="hint-callout">
                    <Lightbulb size={18} />
                    <div>
                      <strong>Hint:</strong> <MathText text={currentQuestion.hint} />
                    </div>
                  </div>
                )}

                {/* Solution & Result Box after Reveal/Check */}
                {isChecked && (
                  <div
                    className={`check-result-card ${
                      currentAttempt?.isCorrect === true
                        ? 'result-correct'
                        : currentAttempt?.isCorrect === false
                          ? 'result-wrong'
                          : 'result-neutral'
                    } ${showAnswerBurst ? `burst-${showAnswerBurst}` : ''}`}
                  >
                    <div className="result-top-row">
                      <div className="result-verdict">
                        {currentAttempt?.isCorrect === true ? (
                          <>
                            <CheckCircle2 size={24} />
                            <span>Correct! +{currentAttempt.awardedPoints} pts</span>
                          </>
                        ) : currentAttempt?.isCorrect === false ? (
                          <>
                            <XCircle size={24} />
                            <span>
                              Answer:{' '}
                              <strong>
                                <MathText text={currentQuestion.correctAnswer || 'See solution'} />
                              </strong>
                            </span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 size={24} />
                            <span>
                              Final Answer:{' '}
                              <strong>
                                <MathText
                                  text={currentQuestion.correctAnswer || 'See explanation below'}
                                />
                              </strong>
                            </span>
                          </>
                        )}
                      </div>
                      <span className="result-time-pill">
                        Time: {currentAttempt?.timeUsedSeconds}s
                      </span>
                    </div>

                    {currentQuestion.explanation && (
                      <div className="result-explanation">
                        <strong>Explanation:</strong>{' '}
                        <MathText text={currentQuestion.explanation} />
                      </div>
                    )}

                    {currentQuestion.solutionImageDataUrl && (
                      <div className="result-solution-img">
                        <img src={currentQuestion.solutionImageDataUrl} alt="Teacher solution" />
                      </div>
                    )}

                    {/* Quick teacher mark buttons after reveal */}
                    <div className="result-teacher-mark">
                      <span>Teacher Mark:</span>
                      <button
                        type="button"
                        className={`btn btn-sm ${
                          currentAttempt?.isCorrect === true ? 'btn-success' : 'btn-secondary'
                        }`}
                        onClick={() => handleCheckAnswer(true)}
                      >
                        <CheckCircle2 size={14} />
                        <span>Correct (+{currentQuestion.points})</span>
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${
                          currentAttempt?.isCorrect === false ? 'btn-danger' : 'btn-secondary'
                        }`}
                        onClick={() => handleCheckAnswer(false)}
                      >
                        <XCircle size={14} />
                        <span>Incorrect</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {settings.layout === 'annotate' && (
                <div className="annotate-overlay-layer">
                  <WhiteboardCanvas
                    questionId={currentQuestion.id}
                    theme={settings.boardTheme}
                    background="blank"
                    onChangeBackground={(bg) => updateSettings({ canvasBg: bg })}
                    transparent
                    clearSignal={clearBoardSignal}
                    boardStore={boardStoreRef.current}
                  />
                </div>
              )}
            </div>

            {/* Answer Entry & Check Footer (No A/B/C/D Options) */}
            <div className="answer-action-dock">
              <div className="numerical-dock">
                <div className="numerical-input-row">
                  <input
                    type="text"
                    disabled={inputLocked}
                    value={draftAnswer}
                    onChange={(e) => setDraftAnswer(e.target.value)}
                    placeholder="Type final answer (or solve on the board and click Check)..."
                    className="numerical-input"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !isChecked) handleCheckAnswer();
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowTouchPad((s) => !s)}
                  >
                    {showTouchPad ? 'Hide Keypad' : 'Keypad'}
                  </button>
                </div>

                {showTouchPad && !inputLocked && (
                  <div className="touch-keypad">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9', '-', '0', '.'].map((k) => (
                      <button key={k} type="button" onClick={() => setDraftAnswer((d) => d + k)}>
                        {k}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="kp-wide"
                      onClick={() => setDraftAnswer((d) => d.slice(0, -1))}
                    >
                      <Delete size={16} /> Back
                    </button>
                    <button
                      type="button"
                      className="kp-wide"
                      onClick={() => setDraftAnswer('')}
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>

              <div className="check-next-bar">
                {!isChecked ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-lg check-btn"
                    onClick={() => handleCheckAnswer()}
                  >
                    <CheckCircle2 size={20} />
                    <span>
                      {draftAnswer.trim()
                        ? `Check Final Answer (${draftAnswer.trim()})`
                        : 'Reveal & Check Answer'}
                    </span>
                  </button>
                ) : (
                  <div className="post-check-actions">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={handleResetQuestionAttempt}
                    >
                      <RotateCcw size={16} />
                      <span>Retry Question</span>
                    </button>

                    {currentIndex < questions.length - 1 ? (
                      <button
                        type="button"
                        className="btn btn-primary btn-lg next-btn"
                        onClick={() => goToQuestion(currentIndex + 1)}
                      >
                        <span>Next Question (Q{currentIndex + 2})</span>
                        <ArrowRight size={20} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-success btn-lg next-btn"
                        onClick={() => setSettingsModalOpen(true)}
                      >
                        <Trophy size={20} />
                        <span>View Final Score & Report</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Draggable Split Resize Handle */}
        {settings.layout === 'split' && (
          <div
            className="split-resizer"
            title="Drag left or right to resize Question & Whiteboard (double-click to reset)"
            onPointerDown={(e) => {
              e.preventDefault();
              isResizingSplitRef.current = true;
            }}
            onDoubleClick={() => setSplitPercent(50)}
          >
            <GripVertical size={16} />
          </div>
        )}

        {(settings.layout === 'split' || settings.layout === 'whiteboard') && (
          <section className="board-pane">
            <WhiteboardCanvas
              questionId={currentQuestion.id}
              theme={settings.boardTheme}
              background={settings.canvasBg}
              onChangeBackground={(bg) => updateSettings({ canvasBg: bg })}
              clearSignal={clearBoardSignal}
              boardStore={boardStoreRef.current}
            />
          </section>
        )}
      </main>

      {/* Full-View Question Lightbox (replaces cramped zoom) */}
      {expandedImageOpen && currentQuestion.imageDataUrl && (
        <div className="lightbox-backdrop" onClick={() => setExpandedImageOpen(false)}>
          <div className="lightbox-card" onClick={(e) => e.stopPropagation()}>
            <div className="lightbox-header">
              <span>
                Q{currentIndex + 1}: {currentQuestion.title}
              </span>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => setExpandedImageOpen(false)}
              >
                <X size={16} />
                <span>Close Full View (Esc)</span>
              </button>
            </div>
            <div className="lightbox-img-wrap">
              <img src={currentQuestion.imageDataUrl} alt={currentQuestion.title} />
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <PdfStudioModal
        isOpen={pdfModalOpen}
        onClose={() => setPdfModalOpen(false)}
        existingCount={questions.length}
        currentQuestion={currentQuestion}
        onAddQuestion={handleAddPdfQuestion}
        onAddMultipleQuestions={handleAddMultiplePdfQuestions}
        onAttachImageToCurrent={handleAttachImageToCurrent}
      />

      <QuestionEditorModal
        isOpen={editorModalOpen}
        onClose={() => setEditorModalOpen(false)}
        deckTitle={deckTitle}
        onChangeDeckTitle={(nextTitle) => {
          deckTitleRef.current = nextTitle;
          setDeckTitle(nextTitle);
          persistActiveDeck(nextTitle, questionsRef.current, 'Title saved & synced!');
        }}
        questions={questions}
        activeIndex={currentIndex}
        onSelectQuestionIndex={(idx) => goToQuestion(idx)}
        onUpdateQuestions={(next) => {
          questionsRef.current = next;
          setQuestions(next);
          if (currentIndex >= next.length) {
            setCurrentIndex(Math.max(0, next.length - 1));
          }
          persistActiveDeck(deckTitleRef.current, next, 'Changes synced!');
        }}
        onOpenPdfStudio={() => {
          setEditorModalOpen(false);
          setPdfModalOpen(true);
        }}
        onResetDemo={handleResetDemo}
      />

      <SettingsModal
        isOpen={settingsModalOpen}
        onClose={() => setSettingsModalOpen(false)}
        settings={settings}
        onUpdateSettings={updateSettings}
        questions={questions}
        attempts={attempts}
        score={score}
        onAdjustScore={(val) => setScore((s) => Math.max(0, s + val))}
        onResetSession={handleResetSessionProgress}
      />
    </div>
  );
}

export default App;

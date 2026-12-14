import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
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
  Radio,
  Image as ImageIcon,
  Shield,
  Users,
  Camera,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  RotateCcw,
  CheckCircle2,
  Gamepad2,
} from 'lucide-react';
import {
  BoardLayout,
  BoardTheme,
  CanvasBackground,
  CloudPhotoItem,
  Question,
  RemoteCommandType,
  RemotePanelState,
  TeacherDeck,
  TeacherProfile,
} from '../types';
import {
  adminAddTeacher,
  adminCleanupUnusedPhotos,
  adminDeletePhoto,
  adminDeletePhotosBatch,
  adminListPhotos,
  adminRemoveTeacher,
  adminResetTeacherPasscode,
  changeMyPasscode,
  deleteTeacherDeck,
  fetchMyWorkspace,
  fetchTeachers,
  generateUnlockCode,
  loginTeacher,
  pushDeckLiveToPanel,
  saveTeacherDeck,
  sendRemotePanelCommand,
  updateTeacherProfile,
} from '../utils/api';
import { PdfStudioModal } from './PdfStudioModal';
import { QuestionEditorModal } from './QuestionEditorModal';
import { processCapturedImage } from '../utils/imageScanFilter';

interface MobileTeacherPortalProps {
  onGoToSmartPanel: () => void;
}

const MOBILE_TOKEN_KEY = 'ecx_mobile_token';

const ACCENT_OPTIONS = [
  { name: 'ECX Amber-Orange', value: '#f59e0b' },
  { name: 'ECX Blaze Orange', value: '#f97316' },
  { name: 'Sky Cyan', value: '#38bdf8' },
  { name: 'Emerald', value: '#10b981' },
  { name: 'Royal Indigo', value: '#6366f1' },
  { name: 'Coral Rose', value: '#f43f5e' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const MobileTeacherPortal: React.FC<MobileTeacherPortalProps> = ({
  onGoToSmartPanel,
}) => {
  const [teachers, setTeachers] = useState<TeacherProfile[]>([]);
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>('');
  const [passcode, setPasscode] = useState<string>('');
  const [authError, setAuthError] = useState<string>('');
  const [authBusy, setAuthBusy] = useState<boolean>(false);

  // Logged-in state
  const [token, setToken] = useState<string>(() => {
    try {
      return sessionStorage.getItem(MOBILE_TOKEN_KEY) || '';
    } catch {
      return '';
    }
  });
  const [me, setMe] = useState<TeacherProfile | null>(null);
  const [decks, setDecks] = useState<TeacherDeck[]>([]);
  const [activeTab, setActiveTab] = useState<'decks' | 'remote' | 'interface' | 'admin'>('decks');
  const [remoteState, setRemoteState] = useState<RemotePanelState | null>(null);
  const [remoteBusy, setRemoteBusy] = useState<boolean>(false);

  const decksRef = useRef<TeacherDeck[]>(decks);
  decksRef.current = decks;
  const tokenRef = useRef<string>(token);
  tokenRef.current = token;
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingSavesRef = useRef<number>(0);

  // Editing deck
  const [editingDeckId, setEditingDeckId] = useState<string | null>(null);
  const [pdfModalOpen, setPdfModalOpen] = useState<boolean>(false);
  const [editorModalOpen, setEditorModalOpen] = useState<boolean>(false);
  const [bookScanClean, setBookScanClean] = useState<boolean>(true);
  const photoUploadInputRef = useRef<HTMLInputElement>(null);
  const [photoTargetDeckId, setPhotoTargetDeckId] = useState<string>('');

  // Own passcode change
  const [oldPass, setOldPass] = useState<string>('');
  const [newPass, setNewPass] = useState<string>('');

  // Admin: Add Teacher
  const [newTName, setNewTName] = useState<string>('');
  const [newTSubject, setNewTSubject] = useState<string>('');
  const [newTPass, setNewTPass] = useState<string>('');
  const [newTAccent, setNewTAccent] = useState<string>('#38bdf8');
  const [newTTheme, setNewTTheme] = useState<BoardTheme>('dark');
  const [newTAdmin, setNewTAdmin] = useState<boolean>(false);
  const [resetPassMap, setResetPassMap] = useState<Record<string, string>>({});

  // Admin: Cloudinary Photo Manager
  const [cloudPhotos, setCloudPhotos] = useState<CloudPhotoItem[]>([]);
  const [photosTotalBytes, setPhotosTotalBytes] = useState<number>(0);
  const [photosLoading, setPhotosLoading] = useState<boolean>(false);
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<string[]>([]);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState<boolean>(false);
  const [photoBusy, setPhotoBusy] = useState<boolean>(false);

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
    setTimeout(() => setStatusToast(''), 3000);
  };

  const refreshTeachers = useCallback(() => {
    fetchTeachers()
      .then((list) => {
        setTeachers(list);
        if (list.length > 0 && !list.some((t) => t.id === selectedTeacherId)) {
          setSelectedTeacherId(list[0].id);
        }
      })
      .catch((err) => setAuthError(err.message));
  }, [selectedTeacherId]);

  useEffect(() => {
    refreshTeachers();
  }, [refreshTeachers]);

  // Restore signed-in session across page refresh
  useEffect(() => {
    if (!token || me) return;
    let cancelled = false;
    fetchMyWorkspace(token)
      .then((res) => {
        if (cancelled) return;
        setMe(res.teacher);
        setDecks(res.decks);
        if (res.remote) setRemoteState(res.remote);
      })
      .catch(() => {
        if (cancelled) return;
        try {
          sessionStorage.removeItem(MOBILE_TOKEN_KEY);
        } catch {
          // Ignore storage error
        }
        setToken('');
      });
    return () => {
      cancelled = true;
    };
  }, [token, me]);

  // Sync live updates made on Smart Panel back into Phone Portal
  useEffect(() => {
    if (!token || !me) return;
    let es: EventSource | null = null;
    try {
      es = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
      es.addEventListener('deck_updated', (ev) => {
        if (pendingSavesRef.current > 0) return;
        try {
          const data = JSON.parse((ev as MessageEvent).data) as { deck?: TeacherDeck };
          if (!data.deck) return;
          setDecks((prev) => {
            const exists = prev.some((d) => d.id === data.deck!.id);
            const next = exists
              ? prev.map((d) => (d.id === data.deck!.id ? data.deck! : d))
              : [...prev, data.deck!];
            decksRef.current = next;
            return next;
          });
        } catch {
          // Ignore malformed event
        }
      });
      es.addEventListener('panel_state', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as { remote?: RemotePanelState };
          if (data.remote) setRemoteState(data.remote);
        } catch {
          // Ignore malformed event
        }
      });
      es.addEventListener('remote_command', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as { remote?: RemotePanelState };
          if (data.remote) setRemoteState(data.remote);
        } catch {
          // Ignore malformed event
        }
      });
    } catch {
      // Ignore if SSE unsupported
    }
    return () => {
      es?.close();
    };
  }, [token, me]);

  const loadAdminPhotos = useCallback(async (authToken: string) => {
    setPhotosLoading(true);
    try {
      const data = await adminListPhotos(authToken);
      setCloudPhotos(data.items);
      setPhotosTotalBytes(data.totalBytes);
    } catch {
      // Ignore if unauthorized
    } finally {
      setPhotosLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'admin' && me?.isAdmin && token) {
      loadAdminPhotos(token);
      refreshTeachers();
    }
  }, [activeTab, me?.isAdmin, token, loadAdminPhotos, refreshTeachers]);

  useEffect(() => {
    if (!unlockInfo) return;
    const tick = () => {
      const rem = Math.max(0, Math.ceil((unlockInfo.expiresAt - Date.now()) / 1000));
      setSecondsLeft(rem);
      if (rem === 0) setUnlockInfo(null);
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
      try {
        sessionStorage.setItem(MOBILE_TOKEN_KEY, res.token);
      } catch {
        // Ignore storage error
      }
      setToken(res.token);
      setMe(res.teacher);
      setDecks(res.decks);
      if (res.remote) setRemoteState(res.remote);
      setPasscode('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCreateDeck = async () => {
    if (!token || !me) return;
    const newDeck: TeacherDeck = {
      id: `deck-${Date.now()}`,
      title: `Lesson ${decks.length + 1}`,
      updatedAt: Date.now(),
      questions: [
        {
          id: `q-${Date.now()}`,
          title: 'Question 1',
          subject: me.subject,
          prompt: 'Edit or upload a PDF / photo to add questions here...',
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
    showToast('Lesson created & synced!');
  };

  const handlePersistDeck = async (updatedDeck: TeacherDeck) => {
    const authToken = tokenRef.current;
    if (!authToken) return;
    const optimistic = decksRef.current.map((d) => (d.id === updatedDeck.id ? updatedDeck : d));
    decksRef.current = optimistic;
    setDecks(optimistic);

    pendingSavesRef.current += 1;
    saveQueueRef.current = saveQueueRef.current
      .catch(() => {})
      .then(async () => {
        try {
          const res = await saveTeacherDeck(authToken, updatedDeck);
          if (pendingSavesRef.current <= 1) {
            decksRef.current = res.decks;
            setDecks(res.decks);
          }
          showToast('Saved & synced live!');
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Save failed');
        } finally {
          pendingSavesRef.current = Math.max(0, pendingSavesRef.current - 1);
        }
      });
    await saveQueueRef.current;
  };

  const updateDeckAndPersist = (
    deckId: string,
    updater: (latestDeck: TeacherDeck) => TeacherDeck
  ) => {
    const current = decksRef.current.find((d) => d.id === deckId);
    if (!current) return;
    const nextDeck = updater(current);
    void handlePersistDeck(nextDeck);
  };

  const handleDeleteDeck = async (deckId: string) => {
    if (!token || decks.length <= 1) return;
    const res = await deleteTeacherDeck(token, deckId);
    setDecks(res.decks);
    showToast('Lesson deleted & unused photos freed.');
  };

  const handlePushLive = async (deckId: string) => {
    if (!token) return;
    try {
      const res = await pushDeckLiveToPanel(token, deckId);
      setRemoteState((prev) => ({
        deckId,
        deckTitle: res.deckTitle,
        questionIndex: 0,
        totalQuestions: decksRef.current.find((d) => d.id === deckId)?.questions.length || 1,
        timerRunning: false,
        isChecked: false,
        panelUnlocked: prev?.panelUnlocked ?? true,
        commandSeq: Date.now(),
        command: 'jump',
        updatedAt: Date.now(),
      }));
      showToast(`Pushed "${res.deckTitle}" live to Smart Panel!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Push failed');
    }
  };

  const handleRemoteAction = async (
    action: RemoteCommandType,
    deckIdOverride?: string,
    questionIndex?: number
  ) => {
    if (!token || remoteBusy) return;
    setRemoteBusy(true);
    try {
      const targetDeckId = deckIdOverride || remoteState?.deckId || editingDeck?.id || decks[0]?.id;
      const res = await sendRemotePanelCommand(token, {
        action,
        deckId: targetDeckId,
        questionIndex,
      });
      setRemoteState(res.remote);
      if (action === 'prev' || action === 'next' || action === 'jump') {
        showToast(`Classroom Panel → Q${res.remote.questionIndex + 1} / ${res.remote.totalQuestions}`);
      } else if (action === 'timer_toggle') {
        showToast('Sent Timer Start/Pause to classroom panel');
      } else if (action === 'reveal_answer') {
        showToast('Revealed Answer in classroom');
      } else if (action === 'lock_panel') {
        showToast('Classroom Smart Panel locked remotely');
      } else {
        showToast('Updated classroom panel');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Remote command failed');
    } finally {
      setRemoteBusy(false);
    }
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

  const handleDirectPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !photoTargetDeckId) return;
    const deck = decks.find((d) => d.id === photoTargetDeckId);
    if (!deck) return;

    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') return;
      const cleanedDataUrl = await processCapturedImage(reader.result, {
        cleanScan: bookScanClean,
      });
      const newQ: Question = {
        id: `q-photo-${Date.now()}`,
        title: `Photo Question #${deck.questions.length + 1}`,
        subject: me?.subject || 'Class',
        prompt: '',
        imageDataUrl: cleanedDataUrl,
        correctAnswer: '',
        hint: '',
        explanation: '',
        timerSeconds: 45,
        points: 10,
      };
      updateDeckAndPersist(photoTargetDeckId, (latest) => ({
        ...latest,
        questions: [...latest.questions, newQ],
      }));
    };
    reader.readAsDataURL(file);
  };

  const handleSaveInterface = async () => {
    if (!token || !me) return;
    const res = await updateTeacherProfile(token, me);
    setMe(res.teacher);
    showToast('Interface saved & synced live!');
  };

  const handleChangeOwnPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    try {
      await changeMyPasscode(token, oldPass, newPass);
      setOldPass('');
      setNewPass('');
      showToast('Your passcode has been updated!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not change passcode');
    }
  };

  const handleAdminAddTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    try {
      const res = await adminAddTeacher(token, {
        name: newTName,
        subject: newTSubject || 'General',
        passcode: newTPass,
        accentColor: newTAccent,
        boardTheme: newTTheme,
        isAdmin: newTAdmin,
      });
      setTeachers(res.teachers);
      setNewTName('');
      setNewTSubject('');
      setNewTPass('');
      setNewTAdmin(false);
      showToast(`Added teacher ${res.teacher.name}!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to add teacher');
    }
  };

  const handleAdminResetPasscode = async (teacherId: string) => {
    const nextPass = (resetPassMap[teacherId] || '').trim();
    if (!token || nextPass.length < 4) {
      showToast('Enter at least 4 characters for new passcode.');
      return;
    }
    try {
      await adminResetTeacherPasscode(token, teacherId, nextPass);
      setResetPassMap((prev) => ({ ...prev, [teacherId]: '' }));
      showToast('Teacher passcode updated!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update passcode');
    }
  };

  const handleAdminRemoveTeacher = async (t: TeacherProfile) => {
    if (!token) return;
    try {
      const res = await adminRemoveTeacher(token, t.id);
      setTeachers(res.teachers);
      showToast(`Removed ${t.name}.`);
      loadAdminPhotos(token);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not remove teacher');
    }
  };

  const handleDeleteCloudPhoto = async (item: CloudPhotoItem) => {
    if (!token) return;
    try {
      await adminDeletePhoto(token, { url: item.url, publicId: item.publicId });
      showToast('Photo deleted from storage!');
      loadAdminPhotos(token);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete photo');
    }
  };

  const handleCleanupUnusedPhotos = async () => {
    if (!token) return;
    setPhotoBusy(true);
    try {
      const res = await adminCleanupUnusedPhotos(token);
      setCloudPhotos(res.items);
      setPhotosTotalBytes(res.totalBytes);
      setSelectedPhotoIds([]);
      showToast(`Freed ${res.deletedCount} unused photo(s) from Cloudinary!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cleanup failed');
    } finally {
      setPhotoBusy(false);
    }
  };

  const togglePhotoSelection = (id: string) => {
    setConfirmDeleteAll(false);
    setSelectedPhotoIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAllPhotos = () => {
    setConfirmDeleteAll(false);
    if (selectedPhotoIds.length === cloudPhotos.length) {
      setSelectedPhotoIds([]);
    } else {
      setSelectedPhotoIds(cloudPhotos.map((p) => p.id));
    }
  };

  const handleDeleteSelectedPhotos = async () => {
    if (!token || selectedPhotoIds.length === 0) return;
    setPhotoBusy(true);
    try {
      const selectedItems = cloudPhotos
        .filter((p) => selectedPhotoIds.includes(p.id))
        .map((p) => ({ url: p.url, publicId: p.publicId }));
      const res = await adminDeletePhotosBatch(token, { items: selectedItems });
      setCloudPhotos(res.items);
      setPhotosTotalBytes(res.totalBytes);
      setSelectedPhotoIds([]);
      showToast(`Deleted ${res.deletedCount} selected photo(s)!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Batch delete failed');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleDeleteAllPhotos = async () => {
    if (!token || cloudPhotos.length === 0) return;
    setPhotoBusy(true);
    try {
      const res = await adminDeletePhotosBatch(token, { deleteAll: true });
      setCloudPhotos(res.items);
      setPhotosTotalBytes(res.totalBytes);
      setSelectedPhotoIds([]);
      setConfirmDeleteAll(false);
      showToast(`Deleted all ${res.deletedCount} photo(s) from storage!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete all failed');
    } finally {
      setPhotoBusy(false);
    }
  };

  const editingDeck = decks.find((d) => d.id === editingDeckId) || decks[0] || null;

  // ==================== CLEAN TEACHER SIGN-IN VIEW (NO TEMP HINTS) ====================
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
            <span>Smart Panel</span>
          </button>
        </div>

        <div className="mobile-auth-wrap">
          <div className="mobile-auth-card">
            <form className="mobile-form" onSubmit={handleLogin}>
              <h2>Teacher Sign In</h2>
              <p className="mobile-sub">
                Select your profile and enter your passcode to manage lessons, upload PDFs, or unlock the Smart Panel.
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
                      <strong>
                        {t.name} {t.isAdmin ? '• Admin' : ''}
                      </strong>
                      <span>{t.subject}</span>
                    </div>
                  </button>
                ))}
              </div>

              <label className="form-field">
                <span>Passcode</span>
                <input
                  type="password"
                  inputMode="numeric"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Enter your passcode"
                  required
                />
              </label>

              {authError && <div className="error-banner">{authError}</div>}

              <button type="submit" className="btn btn-primary btn-lg" disabled={authBusy}>
                {authBusy ? 'Signing In...' : 'Sign In'}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // ==================== LOGGED-IN TEACHER / ADMIN WORKSPACE ====================
  return (
    <div
      className={`mobile-portal-shell theme-${me.boardTheme}`}
      style={{ '--accent': me.accentColor } as React.CSSProperties}
    >
      <div className="mobile-top-bar">
        <div className="mobile-brand">
          <img
            src={me.boardTheme === 'dark' ? '/ecx-logo-dark.png' : '/ecx-logo.png'}
            alt="ECX"
            className="ecx-mini-logo"
          />
          <span className="teacher-color-dot" style={{ background: me.accentColor }} />
          <div>
            <strong>
              {me.name} {me.isAdmin ? '(Admin)' : ''}
            </strong>
            <div className="mobile-brand-sub">{me.subject}</div>
          </div>
        </div>
        <div className="mobile-top-actions">
          <button type="button" className="btn btn-sm btn-secondary" onClick={onGoToSmartPanel}>
            <Monitor size={15} />
            <span>Panel</span>
          </button>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => {
              try {
                sessionStorage.removeItem(MOBILE_TOKEN_KEY);
              } catch {
                // Ignore storage error
              }
              setMe(null);
              setToken('');
              setUnlockInfo(null);
            }}
            title="Sign Out"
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
            <span>Expires in <strong>{secondsLeft}s</strong> &bull; Single-use</span>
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

      <div className="mobile-portal-tabs">
        <button
          type="button"
          className={activeTab === 'decks' ? 'active' : ''}
          onClick={() => setActiveTab('decks')}
        >
          <BookOpen size={15} />
          <span>Lessons ({decks.length})</span>
        </button>
        <button
          type="button"
          className={activeTab === 'remote' ? 'active' : ''}
          onClick={() => setActiveTab('remote')}
        >
          <Gamepad2 size={15} />
          <span>Remote Control</span>
        </button>
        <button
          type="button"
          className={activeTab === 'interface' ? 'active' : ''}
          onClick={() => setActiveTab('interface')}
        >
          <Palette size={15} />
          <span>Interface &amp; Passcode</span>
        </button>
        {me.isAdmin && (
          <button
            type="button"
            className={activeTab === 'admin' ? 'active' : ''}
            onClick={() => setActiveTab('admin')}
          >
            <Shield size={15} />
            <span>Admin Control</span>
          </button>
        )}
      </div>

      <div className="mobile-portal-content">
        <input
          ref={photoUploadInputRef}
          type="file"
          accept="image/*"
          className="hidden-input"
          onChange={handleDirectPhotoUpload}
        />

        {/* TAB 1: LESSONS */}
        {activeTab === 'decks' && (
          <div className="mobile-decks-section">
            <div className="mobile-section-head">
              <div>
                <h2>Prepared Lessons</h2>
                <p>Changes sync live to your unlocked Smart Panel and Google Sheet automatically.</p>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  className={`btn btn-sm ${bookScanClean ? 'btn-accent' : 'btn-secondary'}`}
                  onClick={() => setBookScanClean((v) => !v)}
                  title="Auto-whitens gray paper shadows and sharpens book ink on camera photo uploads"
                >
                  <Sparkles size={14} />
                  <span>Book Scan: {bookScanClean ? 'ON' : 'OFF'}</span>
                </button>
                <button type="button" className="btn btn-primary" onClick={handleCreateDeck}>
                  <Plus size={16} />
                  <span>New Lesson</span>
                </button>
              </div>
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
                        title="Delete Lesson & Free Unused Photos"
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
                        setPhotoTargetDeckId(deck.id);
                        photoUploadInputRef.current?.click();
                      }}
                      title="Upload or snap a question photo directly from your phone"
                    >
                      <Camera size={15} />
                      <span>Add Photo</span>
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
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={() => {
                        void handlePushLive(deck.id);
                        setActiveTab('remote');
                      }}
                      title="Open Office Remote Control for this lesson on the classroom Smart Panel"
                    >
                      <Gamepad2 size={15} />
                      <span>Remote</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={() => handlePushLive(deck.id)}
                      title="Send this lesson immediately to the already-unlocked Smart Panel"
                    >
                      <Radio size={15} />
                      <span>Push Live</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary unlock-gen-btn"
                      onClick={() => handleGenerateCode(deck.id)}
                    >
                      <KeyRound size={15} />
                      <span>Unlock Code</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 1B: OFFICE / PHONE CLASSROOM REMOTE CONTROL */}
        {activeTab === 'remote' && (() => {
          const controlledDeck =
            decks.find((d) => d.id === remoteState?.deckId) || editingDeck || decks[0] || null;
          const totalQs = controlledDeck?.questions.length || 0;
          const activeQIdx = Math.max(
            0,
            Math.min(Math.max(0, totalQs - 1), remoteState?.questionIndex ?? 0)
          );
          const activeQ = controlledDeck?.questions[activeQIdx] || null;
          const isPanelOnline = remoteState?.panelUnlocked === true;

          return (
            <div className="mobile-stack-cards">
              <div className="remote-status-card">
                <div className="remote-status-head">
                  <div className={`remote-live-badge ${isPanelOnline ? 'online' : 'standby'}`}>
                    <span className="remote-dot" />
                    <span>
                      {isPanelOnline
                        ? 'Classroom Panel Connected'
                        : 'Unlock classroom panel once with a 6-digit code to control slides'}
                    </span>
                  </div>
                  {controlledDeck && (
                    <span className="remote-counter-badge">
                      Q {activeQIdx + 1} / {totalQs}
                    </span>
                  )}
                </div>

                {decks.length > 0 && (
                  <div className="remote-deck-picker">
                    <label>
                      <span>Active Classroom Lesson</span>
                      <select
                        value={controlledDeck?.id || ''}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          void handleRemoteAction('jump', nextId, 0);
                        }}
                      >
                        {decks.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.title} ({d.questions.length} Qs)
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}

                {activeQ && (
                  <div className="remote-now-playing">
                    <div className="remote-now-label">Showing to Class Right Now</div>
                    <div className="remote-now-title">
                      Q{activeQIdx + 1}: {activeQ.title}
                    </div>
                    {activeQ.prompt && (
                      <div className="remote-now-prompt">{activeQ.prompt}</div>
                    )}
                  </div>
                )}

                <div className="remote-nav-row">
                  <button
                    type="button"
                    className="btn btn-secondary remote-nav-btn"
                    disabled={remoteBusy || !controlledDeck || activeQIdx <= 0}
                    onClick={() => handleRemoteAction('prev', controlledDeck?.id)}
                  >
                    <ChevronLeft size={18} />
                    <span>Prev Question</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary remote-nav-btn"
                    disabled={remoteBusy || !controlledDeck || activeQIdx >= totalQs - 1}
                    onClick={() => handleRemoteAction('next', controlledDeck?.id)}
                  >
                    <span>Next Question</span>
                    <ChevronRight size={18} />
                  </button>
                </div>

                <div className="remote-quick-controls">
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={remoteBusy}
                    onClick={() => handleRemoteAction('timer_toggle', controlledDeck?.id)}
                  >
                    {remoteState?.timerRunning ? <Pause size={14} /> : <Play size={14} />}
                    <span>{remoteState?.timerRunning ? 'Pause Timer' : 'Start Timer'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={remoteBusy}
                    onClick={() => handleRemoteAction('timer_add', controlledDeck?.id)}
                  >
                    <span>+15s</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={remoteBusy}
                    onClick={() => handleRemoteAction('timer_reset', controlledDeck?.id)}
                  >
                    <RotateCcw size={14} />
                    <span>Reset</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-accent"
                    disabled={remoteBusy}
                    onClick={() => handleRemoteAction('reveal_answer', controlledDeck?.id)}
                  >
                    <CheckCircle2 size={14} />
                    <span>Reveal Answer</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    disabled={remoteBusy}
                    onClick={() => handleRemoteAction('lock_panel', controlledDeck?.id)}
                  >
                    <Lock size={14} />
                    <span>Lock Panel</span>
                  </button>
                </div>
              </div>

              {controlledDeck && (
                <div className="mobile-interface-card">
                  <h2>Tap Any Page / Question to Show in Class</h2>
                  <div className="remote-questions-grid">
                    {controlledDeck.questions.map((q, idx) => (
                      <button
                        key={q.id}
                        type="button"
                        disabled={remoteBusy}
                        className={`remote-q-tile ${idx === activeQIdx ? 'active' : ''}`}
                        onClick={() => handleRemoteAction('jump', controlledDeck.id, idx)}
                      >
                        <div className="remote-q-tile-top">
                          <span className="remote-q-num">Q{idx + 1}</span>
                          {idx === activeQIdx && <span className="remote-q-live-tag">LIVE</span>}
                        </div>
                        <div className="remote-q-tile-title">{q.title || `Question ${idx + 1}`}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* TAB 2: INTERFACE & PASSCODE */}
        {activeTab === 'interface' && (
          <div className="mobile-stack-cards">
            <div className="mobile-interface-card">
              <h2>My Smart Panel Interface</h2>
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
                  <span>Classroom Greeting</span>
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
                      Dark
                    </button>
                    <button
                      type="button"
                      className={me.boardTheme === 'light' ? 'active' : ''}
                      onClick={() => setMe({ ...me, boardTheme: 'light' })}
                    >
                      Light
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
                    <option value="whiteboard">Whiteboard</option>
                  </select>
                </div>

                <div className="form-field">
                  <span>Whiteboard Pattern</span>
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

              <button type="button" className="btn btn-primary" onClick={handleSaveInterface}>
                <Check size={16} />
                <span>Save &amp; Sync Interface</span>
              </button>
            </div>

            <form className="mobile-interface-card" onSubmit={handleChangeOwnPasscode}>
              <h3>
                <Lock size={16} /> Change My Passcode
              </h3>
              <div className="form-grid">
                <label className="form-field">
                  <span>Current Passcode</span>
                  <input
                    type="password"
                    inputMode="numeric"
                    value={oldPass}
                    onChange={(e) => setOldPass(e.target.value)}
                    required
                  />
                </label>
                <label className="form-field">
                  <span>New Passcode (min 4 chars)</span>
                  <input
                    type="password"
                    inputMode="numeric"
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                    required
                  />
                </label>
              </div>
              <button type="submit" className="btn btn-secondary">
                Update My Passcode
              </button>
            </form>
          </div>
        )}

        {/* TAB 3: ADMIN POWER (PRATEEK SIR) */}
        {activeTab === 'admin' && me.isAdmin && (
          <div className="mobile-stack-cards">
            {/* Add Teacher */}
            <form className="mobile-interface-card" onSubmit={handleAdminAddTeacher}>
              <div className="card-head-flex">
                <h3>
                  <UserPlus size={17} /> Add New Teacher
                </h3>
              </div>
              <div className="form-grid">
                <label className="form-field">
                  <span>Teacher Name</span>
                  <input
                    type="text"
                    value={newTName}
                    onChange={(e) => setNewTName(e.target.value)}
                    placeholder="e.g. Rohit Sir"
                    required
                  />
                </label>
                <label className="form-field">
                  <span>Subject</span>
                  <input
                    type="text"
                    value={newTSubject}
                    onChange={(e) => setNewTSubject(e.target.value)}
                    placeholder="e.g. Chemistry"
                  />
                </label>
                <label className="form-field">
                  <span>Passcode (min 4 chars)</span>
                  <input
                    type="text"
                    value={newTPass}
                    onChange={(e) => setNewTPass(e.target.value)}
                    placeholder="e.g. 1122"
                    required
                  />
                </label>
                <label className="form-field">
                  <span>Theme</span>
                  <select
                    value={newTTheme}
                    onChange={(e) => setNewTTheme(e.target.value as BoardTheme)}
                  >
                    <option value="dark">Dark Navy</option>
                    <option value="light">Light Board</option>
                  </select>
                </label>
              </div>

              <div className="form-field">
                <span>Interface Color</span>
                <div className="accent-swatch-row">
                  {ACCENT_OPTIONS.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      className={`accent-swatch-btn ${newTAccent === c.value ? 'active' : ''}`}
                      style={{ background: c.value }}
                      onClick={() => setNewTAccent(c.value)}
                    />
                  ))}
                </div>
              </div>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={newTAdmin}
                  onChange={(e) => setNewTAdmin(e.target.checked)}
                />
                <span>Grant Admin privileges</span>
              </label>

              <button type="submit" className="btn btn-primary">
                <Plus size={16} />
                <span>Add Teacher</span>
              </button>
            </form>

            {/* Manage Teachers: Passcode Reset & Remove */}
            <div className="mobile-interface-card">
              <h3>
                <Users size={17} /> Manage Teachers ({teachers.length})
              </h3>
              <div className="admin-teacher-list">
                {teachers.map((t) => (
                  <div key={t.id} className="admin-teacher-row">
                    <div className="admin-teacher-info">
                      <span className="teacher-color-dot" style={{ background: t.accentColor }} />
                      <div>
                        <strong>
                          {t.name} {t.isAdmin ? '(Admin)' : ''}
                        </strong>
                        <div className="setting-desc">{t.subject}</div>
                      </div>
                    </div>

                    <div className="admin-teacher-actions">
                      <input
                        type="text"
                        placeholder="New pass"
                        value={resetPassMap[t.id] || ''}
                        onChange={(e) =>
                          setResetPassMap((prev) => ({ ...prev, [t.id]: e.target.value }))
                        }
                      />
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        onClick={() => handleAdminResetPasscode(t.id)}
                      >
                        Set Pass
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        disabled={t.id === me.id}
                        title={t.id === me.id ? 'Cannot remove active admin' : 'Remove teacher'}
                        onClick={() => handleAdminRemoveTeacher(t)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Cloudinary Photo Storage Manager */}
            <div className="mobile-interface-card">
              <div className="card-head-flex">
                <div>
                  <h3>
                    <ImageIcon size={17} /> Online Photo Storage ({cloudPhotos.length} files &bull;{' '}
                    {formatBytes(photosTotalBytes)})
                  </h3>
                  <p className="mobile-sub">
                    Tap photos to select multiple, clean unused images, or clear all storage.
                  </p>
                </div>
                <div className="admin-photo-top-btns">
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={photoBusy}
                    onClick={() => {
                      setConfirmDeleteAll(false);
                      loadAdminPhotos(token);
                    }}
                    title="Refresh photo list"
                  >
                    <RefreshCw size={14} />
                  </button>

                  {cloudPhotos.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      disabled={photoBusy}
                      onClick={handleToggleSelectAllPhotos}
                    >
                      {selectedPhotoIds.length === cloudPhotos.length ? 'Unselect All' : 'Select All'}
                    </button>
                  )}

                  {selectedPhotoIds.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      disabled={photoBusy}
                      onClick={handleDeleteSelectedPhotos}
                    >
                      <Trash2 size={14} />
                      <span>Delete Selected ({selectedPhotoIds.length})</span>
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={photoBusy || !cloudPhotos.some((p) => !p.inUse)}
                    onClick={handleCleanupUnusedPhotos}
                  >
                    <span>Delete Unused</span>
                  </button>

                  {cloudPhotos.length > 0 &&
                    (!confirmDeleteAll ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        disabled={photoBusy}
                        onClick={() => setConfirmDeleteAll(true)}
                      >
                        <Trash2 size={14} />
                        <span>Delete All</span>
                      </button>
                    ) : (
                      <div className="confirm-delete-all-group">
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          disabled={photoBusy}
                          onClick={handleDeleteAllPhotos}
                        >
                          Confirm Delete All ({cloudPhotos.length})?
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          disabled={photoBusy}
                          onClick={() => setConfirmDeleteAll(false)}
                        >
                          Cancel
                        </button>
                      </div>
                    ))}
                </div>
              </div>

              {photosLoading ? (
                <div className="setting-desc">Loading photos from storage...</div>
              ) : cloudPhotos.length === 0 ? (
                <div className="setting-desc">No uploaded photos in storage right now.</div>
              ) : (
                <div className="admin-photos-grid">
                  {cloudPhotos.map((item) => {
                    const isSelected = selectedPhotoIds.includes(item.id);
                    return (
                      <div
                        key={item.id}
                        className={`admin-photo-card ${isSelected ? 'selected' : ''}`}
                        onClick={() => togglePhotoSelection(item.id)}
                      >
                        <div className="admin-photo-select-row">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => {}}
                            aria-label={`Select ${item.id}`}
                          />
                          <span className={item.inUse ? 'status-ok' : 'status-pending'}>
                            {item.inUse ? 'In Use' : 'Unused'}
                          </span>
                        </div>
                        <img src={item.url} alt={item.id} />
                        <div className="admin-photo-meta">
                          <span>{formatBytes(item.bytes)}</span>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            disabled={photoBusy}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteCloudPhoto(item);
                            }}
                          >
                            <Trash2 size={13} />
                            <span>Delete</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {editingDeck && (
        <>
          <PdfStudioModal
            isOpen={pdfModalOpen}
            onClose={() => setPdfModalOpen(false)}
            existingCount={editingDeck.questions.length}
            currentQuestion={editingDeck.questions[0] || null}
            onAddQuestion={(newQ) => {
              updateDeckAndPersist(editingDeck.id, (latest) => ({
                ...latest,
                questions: [...latest.questions, newQ],
              }));
            }}
            onAddMultipleQuestions={(newQs) => {
              updateDeckAndPersist(editingDeck.id, (latest) => ({
                ...latest,
                questions: [...latest.questions, ...newQs],
              }));
            }}
            onAttachImageToCurrent={(target, dataUrl) => {
              updateDeckAndPersist(editingDeck.id, (latest) => {
                if (!latest.questions[0]) return latest;
                return {
                  ...latest,
                  questions: latest.questions.map((q, idx) =>
                    idx === 0
                      ? target === 'question'
                        ? { ...q, imageDataUrl: dataUrl }
                        : { ...q, solutionImageDataUrl: dataUrl }
                      : q
                  ),
                };
              });
            }}
          />

          <QuestionEditorModal
            isOpen={editorModalOpen}
            onClose={() => setEditorModalOpen(false)}
            deckTitle={editingDeck.title}
            onChangeDeckTitle={(title) => {
              updateDeckAndPersist(editingDeck.id, (latest) => ({ ...latest, title }));
            }}
            questions={editingDeck.questions}
            activeIndex={0}
            onSelectQuestionIndex={() => {}}
            onUpdateQuestions={(nextQs: Question[]) => {
              updateDeckAndPersist(editingDeck.id, (latest) => ({ ...latest, questions: nextQs }));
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

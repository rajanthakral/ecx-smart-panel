import React, { useEffect, useState } from 'react';
import {
  X,
  Sliders,
  Moon,
  Sun,
  Trophy,
  RotateCcw,
  CheckCircle2,
  XCircle,
  Clock,
  Cloud,
  RefreshCw,
} from 'lucide-react';
import {
  BoardLayout,
  Question,
  QuestionAttempt,
  SessionSettings,
} from '../types';
import { CloudStatus, fetchCloudStatus, triggerManualSync } from '../utils/api';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: SessionSettings;
  onUpdateSettings: (patch: Partial<SessionSettings>) => void;
  questions: Question[];
  attempts: Record<string, QuestionAttempt>;
  score: number;
  onAdjustScore: (val: number) => void;
  onResetSession: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  questions,
  attempts,
  score,
  onAdjustScore,
  onResetSession,
}) => {
  const [cloudStatus, setCloudStatus] = useState<CloudStatus | null>(null);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    fetchCloudStatus()
      .then(setCloudStatus)
      .catch(() => {});
  }, [isOpen]);

  if (!isOpen) return null;

  const answeredCount = questions.filter((q) => attempts[q.id]?.status === 'checked').length;
  const correctCount = questions.filter((q) => attempts[q.id]?.isCorrect === true).length;

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const res = await triggerManualSync();
      setCloudStatus(res);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-shell modal-lg settings-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-group">
            <Sliders size={22} className="accent-icon" />
            <div>
              <h2>Teacher Control Center & Session Report</h2>
              <p>Customize smart-panel behavior, timer pressure, score, and inspect live class results.</p>
            </div>
          </div>
          <button type="button" className="icon-close-btn" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="settings-body">
          {/* Appearance & Layout */}
          <div className="settings-card">
            <h3>Smart Panel Display</h3>
            <div className="settings-row">
              <div>
                <div className="setting-label">Board Theme</div>
                <div className="setting-desc">Switch between eye-friendly dark slate and bright classroom whiteboard.</div>
              </div>
              <div className="segmented-pills">
                <button
                  type="button"
                  className={settings.boardTheme === 'dark' ? 'active' : ''}
                  onClick={() => onUpdateSettings({ boardTheme: 'dark' })}
                >
                  <Moon size={14} /> Dark
                </button>
                <button
                  type="button"
                  className={settings.boardTheme === 'light' ? 'active' : ''}
                  onClick={() => onUpdateSettings({ boardTheme: 'light' })}
                >
                  <Sun size={14} /> Light
                </button>
              </div>
            </div>

            <div className="settings-row">
              <div>
                <div className="setting-label">Default Workspace Layout</div>
                <div className="setting-desc">Choose how question and solving canvas appear.</div>
              </div>
              <div className="segmented-pills">
                {(
                  [
                    ['split', 'Split'],
                    ['annotate', 'Draw Over Q'],
                    ['question', 'Q Only'],
                    ['whiteboard', 'Board Only'],
                  ] as [BoardLayout, string][]
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    className={settings.layout === val ? 'active' : ''}
                    onClick={() => onUpdateSettings({ layout: val })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Timer & Pressure Behavior */}
          <div className="settings-card">
            <h3>Timer Pressure & Flow Rules</h3>
            <label className="toggle-row">
              <div>
                <div className="setting-label">Auto-Start Timer on Next Question</div>
                <div className="setting-desc">Immediately starts countdown pressure the moment you click Next.</div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoStartTimerOnNext}
                onChange={(e) => onUpdateSettings({ autoStartTimerOnNext: e.target.checked })}
              />
            </label>

            <label className="toggle-row">
              <div>
                <div className="setting-label">Lock Student Answer When Time Hits 00:00</div>
                <div className="setting-desc">Prevents tapping options after time expires (teacher can always add +15s or override).</div>
              </div>
              <input
                type="checkbox"
                checked={settings.lockOnTimeUp}
                onChange={(e) => onUpdateSettings({ lockOnTimeUp: e.target.checked })}
              />
            </label>

            <label className="toggle-row">
              <div>
                <div className="setting-label">Final 10-Second Urgent Tick Sound</div>
                <div className="setting-desc">Audible countdown tick during the last 10 seconds to build excitement.</div>
              </div>
              <input
                type="checkbox"
                checked={settings.pressureTickSound}
                onChange={(e) => onUpdateSettings({ pressureTickSound: e.target.checked })}
              />
            </label>

            <label className="toggle-row">
              <div>
                <div className="setting-label">All Sound Effects (Chime, Buzzer, Clicks)</div>
                <div className="setting-desc">Synthesized classroom audio cues.</div>
              </div>
              <input
                type="checkbox"
                checked={settings.soundEffects}
                onChange={(e) => onUpdateSettings({ soundEffects: e.target.checked })}
              />
            </label>

            <label className="toggle-row">
              <div>
                <div className="setting-label">Auto-Clear Whiteboard on Next Question</div>
                <div className="setting-desc">Start each new question with a fresh clean board.</div>
              </div>
              <input
                type="checkbox"
                checked={settings.clearBoardOnNext}
                onChange={(e) => onUpdateSettings({ clearBoardOnNext: e.target.checked })}
              />
            </label>
          </div>

          {/* Scoreboard */}
          <div className="settings-card">
            <div className="card-head-flex">
              <h3>
                <Trophy size={17} /> Scoreboard
              </h3>
              <div className="team-score-adjust">
                <span>Current Score: <strong>{score}</strong></span>
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => onAdjustScore(-5)}>-5</button>
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => onAdjustScore(5)}>+5</button>
              </div>
            </div>
          </div>

          {/* Cloud Sync & Photo Storage Status */}
          {cloudStatus && (
            <div className="settings-card">
              <div className="card-head-flex">
                <h3>
                  <Cloud size={17} /> Cloud Backup &amp; Photo Storage
                </h3>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  disabled={syncing || !cloudStatus.googleSheet.configured}
                  onClick={handleSyncNow}
                >
                  <RefreshCw size={13} />
                  <span>{syncing ? 'Syncing...' : 'Sync Sheet Now'}</span>
                </button>
              </div>
              <div className="settings-row">
                <div>
                  <div className="setting-label">Dedicated Google Sheet</div>
                  <div className="setting-desc">
                    {cloudStatus.googleSheet.configured
                      ? `Connected${cloudStatus.googleSheet.sheetId ? ` (ID: ${cloudStatus.googleSheet.sheetId})` : ''}`
                      : 'Local mode — add ECX_GSHEET_WEBHOOK_URL to connect your new Sheet'}
                  </div>
                </div>
                <span className={cloudStatus.googleSheet.configured ? 'status-ok' : 'status-pending'}>
                  {cloudStatus.googleSheet.configured ? 'Connected' : 'Local Only'}
                </span>
              </div>
              <div className="settings-row">
                <div>
                  <div className="setting-label">Online Photo Storage</div>
                  <div className="setting-desc">
                    {cloudStatus.photoStorage.configured
                      ? `Cloudinary (${cloudStatus.photoStorage.cloudName} / ${cloudStatus.photoStorage.folder})`
                      : 'Saving locally to /uploads — add ECX_CLOUDINARY_URL for cloud photo URLs'}
                  </div>
                </div>
                <span className={cloudStatus.photoStorage.configured ? 'status-ok' : 'status-pending'}>
                  {cloudStatus.photoStorage.configured ? 'Cloudinary' : 'Local Disk'}
                </span>
              </div>
            </div>
          )}

          {/* Live Session Report */}
          <div className="settings-card">
            <div className="card-head-flex">
              <h3>
                Live Session Report ({answeredCount}/{questions.length} checked, {correctCount} correct)
              </h3>
              <button type="button" className="btn btn-sm btn-danger" onClick={onResetSession}>
                <RotateCcw size={14} />
                <span>Reset Session Progress</span>
              </button>
            </div>

            <div className="report-table-wrap">
              <table className="report-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Question</th>
                    <th>Student Ans</th>
                    <th>Correct Ans</th>
                    <th>Time</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {questions.map((q, idx) => {
                    const att = attempts[q.id];
                    return (
                      <tr key={q.id}>
                        <td>Q{idx + 1}</td>
                        <td>{q.title}</td>
                        <td>{att?.selectedAnswer || '—'}</td>
                        <td><strong>{q.correctAnswer || '—'}</strong></td>
                        <td>
                          {att?.status === 'checked' ? (
                            <span className="inline-time">
                              <Clock size={12} /> {att.timeUsedSeconds}s
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>
                          {att?.status === 'checked' ? (
                            att.isCorrect ? (
                              <span className="status-ok">
                                <CheckCircle2 size={14} /> +{att.awardedPoints}
                              </span>
                            ) : att.isCorrect === false ? (
                              <span className="status-bad">
                                <XCircle size={14} /> Wrong
                              </span>
                            ) : (
                              <span className="status-neutral">Reviewed</span>
                            )
                          ) : (
                            <span className="status-pending">Pending</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

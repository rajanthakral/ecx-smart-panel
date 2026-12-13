import React from 'react';
import { Play, Pause, RotateCcw, Plus, Minus, Volume2, VolumeX, Flame } from 'lucide-react';

interface PressureTimerProps {
  totalSeconds: number;
  remainingSeconds: number;
  isRunning: boolean;
  isTimeUp: boolean;
  soundEnabled: boolean;
  onToggleRun: () => void;
  onReset: () => void;
  onAdjust: (delta: number) => void;
  onToggleSound: () => void;
}

export function formatTimer(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const PressureTimer: React.FC<PressureTimerProps> = ({
  totalSeconds,
  remainingSeconds,
  isRunning,
  isTimeUp,
  soundEnabled,
  onToggleRun,
  onReset,
  onAdjust,
  onToggleSound,
}) => {
  const ratio = totalSeconds > 0 ? Math.max(0, Math.min(1, remainingSeconds / totalSeconds)) : 0;
  const isCritical = !isTimeUp && remainingSeconds <= 10 && remainingSeconds > 0;
  const isWarning = !isTimeUp && !isCritical && ratio <= 0.4;

  const phaseClass = isTimeUp
    ? 'phase-timeup'
    : isCritical
      ? 'phase-critical'
      : isWarning
        ? 'phase-warning'
        : 'phase-calm';

  const radius = 17;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - ratio);

  return (
    <div className={`timer-widget ${phaseClass} ${isRunning ? 'is-running' : ''}`}>
      {/* Circular Progress Ring */}
      <div className="timer-ring-wrap">
        <svg className="timer-ring" width="42" height="42" viewBox="0 0 42 42">
          <circle
            className="timer-ring-track"
            cx="21"
            cy="21"
            r={radius}
            strokeWidth="3.5"
            fill="none"
          />
          <circle
            className="timer-ring-fill"
            cx="21"
            cy="21"
            r={radius}
            strokeWidth="3.5"
            fill="none"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
            transform="rotate(-90 21 21)"
          />
        </svg>
        {isCritical && <Flame size={15} className="timer-flame-icon" />}
      </div>

      {/* Big Tabular Time */}
      <div className="timer-readout">
        <div className="timer-digits">{formatTimer(remainingSeconds)}</div>
        <div className="timer-sub">
          {isTimeUp
            ? "TIME'S UP!"
            : isCritical
              ? 'FINAL SECONDS!'
              : isRunning
                ? 'TIMER LIVE'
                : 'PAUSED'}
        </div>
      </div>

      {/* Quick Teacher Controls */}
      <div className="timer-controls">
        <button
          type="button"
          className={`timer-play-btn ${isRunning ? 'running' : ''}`}
          onClick={onToggleRun}
          title={isRunning ? 'Pause Timer (Space)' : 'Start Timer (Space)'}
        >
          {isRunning ? <Pause size={18} /> : <Play size={18} />}
        </button>

        <button
          type="button"
          className="timer-step-btn"
          onClick={() => onAdjust(-15)}
          title="Subtract 15 seconds"
        >
          <Minus size={14} />
          <span>15s</span>
        </button>

        <button
          type="button"
          className="timer-step-btn"
          onClick={() => onAdjust(15)}
          title="Add 15 seconds"
        >
          <Plus size={14} />
          <span>15s</span>
        </button>

        <button
          type="button"
          className="timer-icon-btn"
          onClick={onReset}
          title="Reset Timer"
        >
          <RotateCcw size={16} />
        </button>

        <button
          type="button"
          className={`timer-icon-btn ${soundEnabled ? '' : 'muted'}`}
          onClick={onToggleSound}
          title={soundEnabled ? 'Mute Timer & SFX' : 'Enable Timer & SFX'}
        >
          {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
        </button>
      </div>
    </div>
  );
};

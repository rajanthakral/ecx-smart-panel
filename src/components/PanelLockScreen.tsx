import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Lock,
  ShieldCheck,
  Delete,
  Unlock,
  Smartphone,
  AlertCircle,
} from 'lucide-react';
import { UnlockedSession } from '../types';
import { verifyUnlockCode } from '../utils/api';

interface PanelLockScreenProps {
  onUnlocked: (session: UnlockedSession) => void;
  onOpenMobilePortal: () => void;
}

export const PanelLockScreen: React.FC<PanelLockScreenProps> = ({
  onUnlocked,
  onOpenMobilePortal,
}) => {
  const [digits, setDigits] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const submittingRef = useRef<boolean>(false);

  const handleSubmitCode = useCallback(
    async (codeToVerify: string) => {
      if (codeToVerify.length !== 6 || submittingRef.current) return;
      submittingRef.current = true;
      setBusy(true);
      setError('');
      try {
        const session = await verifyUnlockCode(codeToVerify);
        setDigits('');
        onUnlocked(session);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Invalid unlock code.');
        setDigits('');
      } finally {
        submittingRef.current = false;
        setBusy(false);
      }
    },
    [onUnlocked]
  );

  const appendDigit = useCallback((d: string) => {
    if (submittingRef.current) return;
    setError('');
    setDigits((prev) => (prev.length >= 6 ? prev : prev + d));
  }, []);

  // Auto-submit once when 6th digit is entered
  useEffect(() => {
    if (digits.length === 6 && !submittingRef.current) {
      const t = window.setTimeout(() => handleSubmitCode(digits), 100);
      return () => window.clearTimeout(t);
    }
  }, [digits, handleSubmitCode]);

  // Support physical keyboard entry on the lock screen
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) {
        appendDigit(e.key);
      } else if (e.key === 'Backspace') {
        setDigits((d) => d.slice(0, -1));
      } else if (e.key === 'Enter' && digits.length === 6) {
        handleSubmitCode(digits);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appendDigit, digits, handleSubmitCode]);

  return (
    <div className="lock-screen-shell">
      <div className="lock-card">
        <div className="ecx-lock-logo-wrap">
          <img src="/ecx-logo-dark.png" alt="Empirical ConceptX (ECX)" className="ecx-lock-logo" />
        </div>

        <div className="lock-heading-row">
          <Lock size={20} className="lock-inline-icon" />
          <h1>Smart Panel Locked</h1>
        </div>
        <p className="lock-subtitle">
          Students cannot access lessons or answers. Enter the{' '}
          <strong>unique 6-digit single-use code</strong> from your ECX Teacher Mobile Portal to unlock your personal interface &amp; prepared questions.
        </p>

        {/* 6 Digit Display Slots */}
        <div className="pin-slots" aria-label="6-digit unlock code">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div
              key={idx}
              className={`pin-slot ${digits[idx] ? 'filled' : ''} ${
                idx === digits.length ? 'current' : ''
              }`}
            >
              {digits[idx] || ''}
            </div>
          ))}
        </div>

        {error && (
          <div className="lock-error-banner">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        {/* Large Touchscreen Numeric Keypad */}
        <div className="lock-keypad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
            <button
              key={num}
              type="button"
              disabled={busy}
              className="lock-key-btn"
              onClick={() => appendDigit(num)}
            >
              {num}
            </button>
          ))}
          <button
            type="button"
            disabled={busy}
            className="lock-key-btn key-muted"
            onClick={() => {
              setDigits('');
              setError('');
            }}
          >
            Clear
          </button>
          <button
            type="button"
            disabled={busy}
            className="lock-key-btn"
            onClick={() => appendDigit('0')}
          >
            0
          </button>
          <button
            type="button"
            disabled={busy}
            className="lock-key-btn key-muted"
            onClick={() => setDigits((d) => d.slice(0, -1))}
            title="Backspace"
          >
            <Delete size={20} />
          </button>
        </div>

        <button
          type="button"
          className="btn btn-primary btn-lg lock-submit-btn"
          disabled={digits.length !== 6 || busy}
          onClick={() => handleSubmitCode(digits)}
        >
          <Unlock size={19} />
          <span>{busy ? 'Verifying Code...' : 'Unlock Smart Panel'}</span>
        </button>

        <div className="lock-footer">
          <div className="lock-security-note">
            <ShieldCheck size={15} />
            <span>Every code expires in 2 minutes &amp; burns immediately after 1 use</span>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onOpenMobilePortal}
          >
            <Smartphone size={15} />
            <span>Teacher Mobile Portal</span>
          </button>
        </div>
      </div>
    </div>
  );
};

import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import useStore from '../../store';
import { t } from '../../i18n';
import './feedback.css';

const TOAST_MS = { success: 3000, warning: 5000 };

const useFeedback = create(() => ({ toasts: [], dialogs: [] }));
let nextId = 1;

function showToast(type, message) {
  const id = nextId++;
  useFeedback.setState((s) => ({ toasts: [...s.toasts, { id, type, message }] }));
  setTimeout(() => {
    useFeedback.setState((s) => ({ toasts: s.toasts.filter((toast) => toast.id !== id) }));
  }, TOAST_MS[type]);
}

// Dialogs are queued: the next one opens after the current one is closed.
function openDialog(dialog) {
  return new Promise((resolve) => {
    useFeedback.setState((s) => ({
      dialogs: [...s.dialogs, { ...dialog, id: nextId++, resolve }]
    }));
  });
}

function errorDetails(error) {
  const details = error?.response?.data?.detail || error?.message || error;
  if (!details) return '';
  return typeof details === 'string' ? details : JSON.stringify(details, null, 2);
}

export const notify = {
  success: (message) => showToast('success', message),
  warning: (message) => showToast('warning', message),
  // error: Error, axios error or string; shown under "Details".
  error: (message, error) => openDialog({ type: 'error', message, details: errorDetails(error) })
};

// Resolves to true when confirmed, false on Cancel or Esc.
export const confirmDialog = ({ title, message, confirmText, danger = false }) =>
  openDialog({ type: 'confirm', title, message, confirmText, danger });

// Resolves to the trimmed text, or null on Cancel or Esc.
export const promptDialog = ({ title, message, defaultValue = '', confirmText }) =>
  openDialog({ type: 'prompt', title, message, defaultValue, confirmText });

// Stays open until close(); Cancel or Esc closes it and calls onCancel.
export function openProgress({ title, message, onCancel }) {
  const id = nextId++;
  useFeedback.setState((s) => ({
    dialogs: [...s.dialogs, { type: 'progress', id, title, message, percent: 0, resolve: onCancel }]
  }));

  return {
    update: (percent) => useFeedback.setState((s) => ({
      dialogs: s.dialogs.map((d) => (d.id === id ? { ...d, percent } : d))
    })),
    close: () => useFeedback.setState((s) => ({ dialogs: s.dialogs.filter((d) => d.id !== id) }))
  };
}

const ICON_PATHS = {
  success: 'M4 8.5l2.7 2.7L12 5.5',
  warning: 'M8 4v5M8 11.5v.5',
  error: 'M5 5l6 6M11 5l-6 6',
  confirm: 'M6 6.2a2 2 0 1 1 2.8 1.9c-.5.3-.8.6-.8 1.4M8 11.7v.3',
  prompt: 'M4.5 11.5l.5-2 5-5 1.5 1.5-5 5z',
  progress: 'M8 11.5v-7M5 7.5l3-3 3 3'
};

function FeedbackIcon({ type }) {
  return (
    <svg className={`belt-feedback-icon is-${type}`} viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="8" />
      <path d={ICON_PATHS[type]} />
    </svg>
  );
}

function FeedbackDialog({ dialog }) {
  const locale = useStore((s) => s.locale);
  const dialogRef = useRef(null);
  const focusRef = useRef(null);
  const [copied, setCopied] = useState(false);
  const [text, setText] = useState(dialog.defaultValue || '');
  const isPrompt = dialog.type === 'prompt';
  const isProgress = dialog.type === 'progress';
  const isConfirm = dialog.type === 'confirm' || isPrompt;

  useEffect(() => {
    if (!dialogRef.current.open) dialogRef.current.showModal();
    focusRef.current?.focus();
    focusRef.current?.select?.();
  }, []);

  const close = (value) => dialogRef.current.close(value);

  // Runs for buttons and for Esc.
  const handleClose = () => {
    const confirmed = dialogRef.current.returnValue === 'confirm';
    if (isPrompt) dialog.resolve(confirmed ? text.trim() : null);
    else dialog.resolve(confirmed);
    useFeedback.setState((s) => ({ dialogs: s.dialogs.filter((d) => d.id !== dialog.id) }));
  };

  const copyDetails = async () => {
    try {
      await navigator.clipboard.writeText(dialog.details);
      setCopied(true);
    } catch {
      // Clipboard is unavailable without HTTPS: the text can still be selected by hand.
      setCopied(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className={`belt-feedback-dialog is-${dialog.type}`}
      aria-labelledby="belt-feedback-title"
      aria-describedby="belt-feedback-message"
      onClose={handleClose}
    >
      <header>
        <FeedbackIcon type={dialog.type} />
        <h2 id="belt-feedback-title">{dialog.title || t(locale, 'common.error')}</h2>
      </header>

      <div className="belt-feedback-body">
        <p id="belt-feedback-message">{dialog.message}</p>
        {isPrompt && (
          <input
            type="text"
            ref={focusRef}
            className="belt-feedback-input"
            aria-labelledby="belt-feedback-message"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && text.trim()) {
                e.preventDefault();
                close('confirm');
              }
            }}
          />
        )}
        {isProgress && (
          <div className="belt-feedback-progress">
            <progress max="100" value={dialog.percent} aria-labelledby="belt-feedback-title" />
            <span>{dialog.percent}%</span>
          </div>
        )}
        {dialog.details && (
          <details>
            <summary>{t(locale, 'common.details')}</summary>
            <pre>{dialog.details}</pre>
            {navigator.clipboard && (
              <button type="button" className="belt-feedback-button" onClick={copyDetails}>
                {t(locale, copied ? 'common.copied' : 'common.copy')}
              </button>
            )}
          </details>
        )}
      </div>

      <footer>
        {isConfirm && (
          <button
            type="button"
            ref={dialog.danger || isPrompt ? null : focusRef}
            disabled={isPrompt && !text.trim()}
            className={`belt-feedback-button ${dialog.danger ? 'is-danger' : 'is-primary'}`}
            onClick={() => close('confirm')}
          >
            {dialog.confirmText}
          </button>
        )}
        {/* A destructive action never gets the initial focus. */}
        <button
          type="button"
          ref={!isConfirm || dialog.danger ? focusRef : null}
          className="belt-feedback-button"
          onClick={() => close('')}
        >
          {t(locale, isConfirm || isProgress ? 'common.cancel' : 'common.close')}
        </button>
      </footer>
    </dialog>
  );
}

// Mounted once, next to <App />.
export function FeedbackHost() {
  const toasts = useFeedback((s) => s.toasts);
  const dialog = useFeedback((s) => s.dialogs[0]);

  return (
    <>
      <div className="belt-toasts" role="status">
        {toasts.map((toast) => (
          <div key={toast.id} className="belt-toast">
            <FeedbackIcon type={toast.type} />
            <span>{toast.message}</span>
          </div>
        ))}
      </div>
      {dialog && <FeedbackDialog key={dialog.id} dialog={dialog} />}
    </>
  );
}

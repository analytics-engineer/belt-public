import { useRef, useState } from 'react';
import axios from 'axios';
import useStore from '../../store';
import { t } from '../../i18n';
import { TopbarIcon } from '../../TopbarButton';

const MAX_LOGO_SIZE = 200 * 1024;
const MIN_LOGO_HEIGHT = 28;
const MAX_LOGO_RATIO = 5;

const readDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

const readImageSize = (url) => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
  image.onerror = () => reject(new Error('Not an image'));
  image.src = url;
});

export default function SettingsModal({ API_URL, email, onClose }) {
  const {
    theme,
    locale,
    logo,
    canEditLogo,
    setTheme,
    setLocale,
    setLogo
  } = useStore();
  const fileInputRef = useRef(null);
  const [logoFile, setLogoFile] = useState(null);
  const [errorText, setErrorText] = useState('');

  // Тема, язык и логотип меняются сразу, поэтому при отмене возвращаем то, что было при открытии.
  const [initial] = useState({ theme, locale, logo });

  const applyTheme = (value) => {
    setTheme(value);
    document.body.dataset.theme = value;
  };

  const cancelSettings = () => {
    applyTheme(initial.theme);
    setLocale(initial.locale);
    setLogo(initial.logo);
    onClose();
  };

  const chooseLogo = async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;

    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setErrorText(t(locale, 'settings.logoWrongType'));
      return;
    }
    if (file.size > MAX_LOGO_SIZE) {
      setErrorText(t(locale, 'settings.logoTooBig'));
      return;
    }

    try {
      const url = await readDataUrl(file);
      const { width, height } = await readImageSize(url);

      if (height < MIN_LOGO_HEIGHT || width < height || width > height * MAX_LOGO_RATIO) {
        setErrorText(`${t(locale, 'settings.logoWrongSize')} ${width}×${height}`);
        return;
      }

      setErrorText('');
      setLogoFile(file);
      setLogo(url);
    } catch {
      setErrorText(t(locale, 'settings.logoWrongType'));
    }
  };

  const resetLogo = () => {
    setErrorText('');
    setLogoFile(null);
    setLogo(null);
  };

  const saveLogo = async () => {
    if (logo === initial.logo) return;

    if (logo) {
      const body = new FormData();
      body.append('file', logoFile);
      await axios.post(`${API_URL}/logo`, body);
    } else {
      await axios.delete(`${API_URL}/logo`);
    }
  };

  const saveSettings = async () => {
    try {
      await saveLogo();
    } catch (e) {
      setErrorText(e.response?.data?.detail || e.message);
      return;
    }

    await fetch(`${API_URL}/api/user-settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        theme_code: theme,
        locale_code: locale
      })
    });

    document.body.dataset.theme = theme;
    document.documentElement.lang = locale;
    onClose();
  };

  return (
    <aside className="belt-side-panel" aria-label={t(locale, 'settings.title')}>
      <div className="belt-side-panel-header">
        <span>{t(locale, 'settings.title')}</span>
        <button
          type="button"
          className="belt-side-panel-close"
          onClick={cancelSettings}
          title={t(locale, 'common.close')}
          aria-label={t(locale, 'common.close')}
        >
          ×
        </button>
      </div>

      <div className="belt-side-panel-body">
        <label>
          {t(locale, 'settings.language')}
          <select value={locale} onChange={(e) => setLocale(e.target.value)}>
            <option value="en">English</option>
            <option value="ru">Русский</option>
          </select>
        </label>

        <label>
          {t(locale, 'settings.theme')}
          <select value={theme} onChange={(e) => applyTheme(e.target.value)}>
            <option value="dark">Dark</option>
            <option value="light">Light</option>
            <option value="grey">Grey</option>
          </select>
        </label>

        <div>
          E-mail
          <div className="belt-side-panel-value">{email}</div>
        </div>

        {canEditLogo && (
          <div>
            {t(locale, 'settings.logo')}
            <div className="belt-side-panel-logo">
              <button type="button" className="belt-action" onClick={() => fileInputRef.current.click()}>
                <TopbarIcon icon="upload" size={16} />
                {t(locale, 'settings.logoUpload')}
              </button>
              {logo && (
                <button type="button" className="belt-action" onClick={resetLogo}>
                  {t(locale, 'settings.logoReset')}
                </button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={chooseLogo}
                hidden
              />
            </div>
            <div className="belt-side-panel-hint">{t(locale, 'settings.logoHint')}</div>
          </div>
        )}

        {errorText && <div style={{ color: 'var(--danger)' }}>{errorText}</div>}

        <div className="belt-side-panel-about">
          Developed by Igor Gorin
          <br />
          <a href="https://github.com/analytics-engineer" target="_blank" rel="noreferrer">
            https://github.com/analytics-engineer
          </a>
        </div>
      </div>

      <div className="belt-side-panel-footer">
        <button className="belt-action" onClick={cancelSettings}>
          {t(locale, 'common.cancel')}
        </button>

        <button onClick={saveSettings} className="belt-action belt-action-primary">
          <TopbarIcon icon="check" size={16} />
          {t(locale, 'common.apply')}
        </button>
      </div>
    </aside>
  );
}

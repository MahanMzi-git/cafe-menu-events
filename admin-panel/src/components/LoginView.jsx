import { useState } from 'react';
import { useLanguage } from '../i18n/index.js';
import Icon from './Icon.jsx';
import { asset } from '../services/content.js';

export default function LoginView({ onLogin, notice = '', busy = false, error = '' }) {
  const { t } = useLanguage();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [fieldError, setFieldError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    if (!username.trim() || !password) {
      setFieldError('نام کاربری و رمز عبور را وارد کنید.');
      return;
    }
    setFieldError('');
    await onLogin(username.trim(), password);
  }

  return (
    <main className="admin-auth-screen" id="main-content" tabIndex="-1">
      <section className="surface admin-auth-card" aria-labelledby="admin-login-heading">
        <div className="admin-auth-brand">
          <img src={asset('/assets/cafe/images/sinadia-logo-blue.png')} alt="" width="56" height="56" />
          <div>
            <h1 id="admin-login-heading">{t('ورود به پنل مدیریت سینادیا')}</h1>
            <p>{t('دسترسی فقط برای اعضای مجاز تیم مدیریت امکان‌پذیر است.')}</p>
          </div>
        </div>

        {notice && (
          <p className="form-note" role="status">
            {t(notice)}
          </p>
        )}
        {(fieldError || error) && (
          <p className="field-error" role="alert">
            {t(fieldError || error)}
          </p>
        )}

        <form className="record-form" onSubmit={handleSubmit} noValidate>
          <div className="form-fields">
            <label className="field full-field">
              {t('نام کاربری')}
              <input
                name="username"
                type="text"
                autoComplete="username"
                dir="ltr"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={busy}
                required
              />
            </label>
            <label className="field full-field">
              {t('رمز عبور')}
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={busy}
                required
              />
            </label>
          </div>
          <div className="form-actions">
            <button className="primary-button" type="submit" disabled={busy}>
              {busy ? t('در حال ورود…') : t('ورود به مدیریت')} <Icon name="check" size={18} />
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}

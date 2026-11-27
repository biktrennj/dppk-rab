/**
 * Fitur Autentikasi: Halaman Login (Admin & Reader)
 * Menampilkan halaman login penuh layar (full-screen) sebelum pengguna masuk ke aplikasi.
 */

import { store } from '../state/store.js?v=202713';
import { showToast } from '../components/toast.js?v=202713';

export function renderLoginPage(onLoginSuccess) {
  let overlay = document.getElementById('login-page-overlay');
  if (store.isLoggedIn()) {
    if (overlay) overlay.remove();
    return;
  }

  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'login-page-overlay';
    overlay.className = 'login-page-overlay';
    document.body.appendChild(overlay);
  }

  overlay.innerHTML = `
    <div class="login-shell">
      <!-- Kiri: Panel Branding Royal Blue -->
      <div class="login-brand-pane">
        <div>
          <div class="login-brand-badge">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>
            <span>PERENCANAAN BIKTREN 2027</span>
          </div>
          <h1 class="login-brand-title">Sistem Informasi DPPK, RAB &amp; Kalender Kerja</h1>
          <p class="login-brand-desc">
            Platform perencanaan program, kegiatan, jadwal multi-tanggal, dan anggaran belanja terintegrasi Google Sheets.
          </p>
        </div>

        <div class="login-quote-box">
          <div class="login-quote-mark">&ldquo;</div>
          <p class="login-quote-text">
            &ldquo;Dalam merencanakan dan melaksanakan program dan kegiatan pesantren: lakukan seideal mungkin, bila tidak bisa maka lakukan secara realistis, dan jika masih belum bisa lakukan secara rasional&rdquo;.
          </p>
          <div class="login-quote-author">
            <span class="login-quote-bar"></span>
            <div>
              <div style="font-weight:800; font-size:11px; letter-spacing:0.05em;">KEPALA PONDOK</div>
              <div style="font-size:11px; opacity:0.8;">Pesantren Nurul Jadid</div>
            </div>
          </div>
        </div>
      </div>

      <!-- Kanan: Form Login -->
      <div class="login-form-pane">
        <div class="login-form-header">
          <h2>Selamat Datang</h2>
          <p>Silakan masuk menggunakan akun <strong>Admin</strong> atau <strong>Reader</strong> Anda</p>
        </div>

        <form id="login-auth-form" class="login-form" autocomplete="on">
          <div class="form-group">
            <label class="form-label" for="login-username">Username</label>
            <div class="filter-input-wrap">
              <span class="filter-input-icon">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
              </span>
              <input
                type="text"
                id="login-username"
                class="form-control"
                placeholder="Masukkan username..."
                required
                autofocus
              />
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="login-password">Password</label>
            <div class="filter-input-wrap" style="position:relative;">
              <span class="filter-input-icon">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
              </span>
              <input
                type="password"
                id="login-password"
                class="form-control"
                style="padding-right:40px;"
                placeholder="Masukkan password..."
                required
              />
              <button
                type="button"
                id="login-toggle-pass"
                class="login-pass-eye"
                title="Tampilkan / Sembunyikan Password"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
              </button>
            </div>
          </div>

          <div id="login-error-alert" class="login-error-box" style="display:none;"></div>

          <button type="submit" class="btn btn-primary login-submit-btn">
            <span>Masuk ke Aplikasi</span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
          </button>
        </form>

        <div class="login-demo-hint">
          <div class="text-xs text-muted" style="margin-bottom:8px; font-weight:600;">
            Pintasan Akun Bawaan (Bisa dikelola di menu <strong>Users</strong>):
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-xs" data-quick-login="admin">
              Isi Akun Admin (admin / 123)
            </button>
            <button type="button" class="btn btn-secondary btn-xs" data-quick-login="reader">
              Isi Akun Reader (reader / 123)
            </button>
          </div>
        </div>
      </div>
    </div>
  `;

  const form = overlay.querySelector('#login-auth-form');
  const userInp = overlay.querySelector('#login-username');
  const passInp = overlay.querySelector('#login-password');
  const togglePassBtn = overlay.querySelector('#login-toggle-pass');
  const errorBox = overlay.querySelector('#login-error-alert');

  togglePassBtn?.addEventListener('click', () => {
    passInp.type = passInp.type === 'password' ? 'text' : 'password';
  });

  overlay.querySelectorAll('[data-quick-login]').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetUser = btn.getAttribute('data-quick-login');
      const found = store.getUsers().find(u => u.username.toLowerCase() === targetUser);
      userInp.value = found ? found.username : targetUser;
      passInp.value = found ? found.password : '123';
      errorBox.style.display = 'none';
    });
  });

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const res = store.login(userInp.value, passInp.value);
    if (!res.ok) {
      errorBox.textContent = res.message;
      errorBox.style.display = 'block';
      return;
    }

    overlay.remove();
    showToast(`Selamat datang, ${res.user.namaLengkap} (${res.user.role.toUpperCase()})!`, 'success');
    if (typeof onLoginSuccess === 'function') {
      onLoginSuccess(res.user);
    }
  });
}

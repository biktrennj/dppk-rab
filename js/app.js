/**
 * Main Application Entry Point & Clean URL Router (History API)
 * Mengkoordinasikan autentikasi Login (Admin & Reader), navigasi antar fitur dengan URL berbeda per menu:
 * - /dashboard
 * - /dppk (serta /dppk?kegiatan=ID untuk Detail Rincian RAB & Waktu Pelaksanaan Per Kegiatan)
 * - /rab
 * - /kalender
 * - /master
 * - /users
 * - /pengaturan
 * serta status sinkronisasi real-time di Topbar dan Sidebar.
 */

import { store } from './state/store.js?v=202732';
import { renderDashboardView } from './features/dashboardView.js?v=202732';
import { renderDppkView } from './features/dppkView.js?v=202732';
import { renderRabView } from './features/rabView.js?v=202732';
import { renderKalenderView } from './features/kalenderView.js?v=202732';
import { renderMasterDataView } from './features/masterDataView.js?v=202732';
import { renderUsersView } from './features/usersView.js?v=202732';
import { renderSyncSettingsView } from './features/syncSettingsView.js?v=202732';
import { renderLoginPage } from './features/loginView.js?v=202732';
import { pullFromGoogleSheets, pushToGoogleSheets, scheduleAutoPushToGoogleSheets } from './services/googleSheetsService.js?v=202732';
import { showToast } from './components/toast.js?v=202732';
import { APP_CONFIG } from './config/constants.js?v=202732';

const TAB_META = {
  dashboard: {
    slug: 'dashboard',
    pageTitle: 'Dashboard',
    title: 'Dashboard Ringkasan Perencanaan & Anggaran',
    subtitle: 'Rekapitulasi otomatis DPPK (Program & Kegiatan) beserta Rencana Anggaran Belanja (RAB)'
  },
  dppk: {
    slug: 'dppk',
    pageTitle: 'Data DPPK',
    title: 'Data DPPK — Dokumen Perencanaan Program & Kegiatan',
    subtitle: 'Pilih Satker & Sub Satker, kelola Program, Kegiatan, Indikator, Sasaran, dan Multi-Tanggal Pelaksanaan'
  },
  rab: {
    slug: 'rab',
    pageTitle: 'RAB & Rincian',
    title: 'RAB & Rincian Bulanan — Rencana Anggaran Belanja',
    subtitle: 'Rincian item belanja per Kegiatan dengan 2 tampilan tabel (Tabel RAB Spreadsheet & Tabel Rincian Per Tanggal)'
  },
  kalender: {
    slug: 'kalender',
    pageTitle: 'Kalender Kerja',
    title: 'Kalender Kerja — Jadwal Pelaksanaan Program & Kegiatan',
    subtitle: 'Visualisasi kalender bulanan & tahunan lengkap dengan penanggalan Hijriyah dan rincian jadwal kegiatan'
  },
  master: {
    slug: 'master',
    pageTitle: 'Master Data',
    title: 'Master Data Satuan Kerja & Katalog Belanja',
    subtitle: 'Kelola daftar referensi Satuan Kerja, Sub Satuan Kerja, dan 3.412+ standar harga Katalog'
  },
  users: {
    slug: 'users',
    pageTitle: 'Users',
    title: 'Manajemen Users — Akun Admin & Reader',
    subtitle: 'Kelola daftar pengguna aplikasi (Nama Lengkap, Username, Password, serta Kategori Admin & Reader)'
  },
  sync: {
    slug: 'pengaturan',
    pageTitle: 'Pengaturan',
    title: 'Pengaturan & Koneksi Database Google Sheets',
    subtitle: ' Pengaturan batas waktu input perencanaan dan sinkronisasi dua arah Google Spreadsheet'
  }
};

function updateDocumentPageTitle(tabName, options = {}) {
  if (!store.isLoggedIn()) {
    document.title = 'Login';
    return;
  }
  const meta = TAB_META[tabName] || TAB_META.dashboard;
  if (tabName === 'dppk' && options && options.detailKegiatanId) {
    const rawId = String(options.detailKegiatanId).trim();
    const norm = rawId.toLowerCase();
    const keg =
      store.state.kegiatans.find(k => k.id === rawId) ||
      store.state.kegiatans.find(k => String(k.kode || '').trim().toLowerCase() === norm) ||
      store.state.kegiatans.find(k => String(k.nama || '').trim().toLowerCase() === norm);
    if (keg && keg.nama) {
      document.title = keg.nama;
      return;
    }
    document.title = 'Data DPPK';
    return;
  }
  document.title = meta.pageTitle;
}

const SLUG_TO_TAB = {
  dashboard: 'dashboard',
  dppk: 'dppk',
  rab: 'rab',
  kalender: 'kalender',
  master: 'master',
  users: 'users',
  pengaturan: 'sync',
  sync: 'sync'
};

function getBasePathPrefix() {
  const path = window.location.pathname || '/';
  if (path === '/dppk-rab' || path.startsWith('/dppk-rab/')) {
    return '/dppk-rab';
  }
  return '';
}

function buildUrlForRoute(tabName, options = {}) {
  const meta = TAB_META[tabName] || TAB_META.dashboard;
  const base = getBasePathPrefix();
  const params = new URLSearchParams();
  if (tabName === 'dppk' && options && options.detailKegiatanId) {
    params.set('kegiatan', options.detailKegiatanId);
  }
  const qs = params.toString();
  return `${base}/${meta.slug}${qs ? `?${qs}` : ''}`;
}

function parseRouteFromLocation() {
  // Cek apakah baru dialihkan dari 404.html (GitHub Pages SPA direct URL refresh)
  let rawPathAndQuery = '';
  try {
    const redirected = sessionStorage.getItem('__spa_redirect_path__');
    if (redirected) {
      sessionStorage.removeItem('__spa_redirect_path__');
      rawPathAndQuery = redirected;
    }
  } catch (e) {}

  let pathname = window.location.pathname || '/';
  let search = window.location.search || '';
  if (rawPathAndQuery) {
    const qIdx = rawPathAndQuery.indexOf('?');
    const hIdx = rawPathAndQuery.indexOf('#');
    if (qIdx >= 0) {
      pathname = rawPathAndQuery.slice(0, qIdx);
      search = hIdx >= qIdx ? rawPathAndQuery.slice(qIdx, hIdx) : rawPathAndQuery.slice(qIdx);
    } else if (hIdx >= 0) {
      pathname = rawPathAndQuery.slice(0, hIdx);
      search = '';
    } else {
      pathname = rawPathAndQuery;
      search = '';
    }
  }

  const base = getBasePathPrefix();
  let relPath = pathname;
  if (base && relPath.startsWith(base)) {
    relPath = relPath.slice(base.length);
  }
  relPath = relPath.replace(/^\/+|\/+$/g, '');
  if (relPath.toLowerCase() === 'index.html') relPath = '';

  const seg = relPath.split('/')[0]?.toLowerCase() || '';
  if (seg && SLUG_TO_TAB[seg]) {
    const tab = SLUG_TO_TAB[seg];
    const params = new URLSearchParams(search);
    const options = {};
    if (tab === 'dppk' && params.get('kegiatan')) {
      options.detailKegiatanId = params.get('kegiatan');
    }
    return { tab, options, fromUrl: true };
  }

  return {
    tab: store.getUiState('currentTab', 'dashboard'),
    options: store.getUiState('currentTabOptions', {}),
    fromUrl: false
  };
}

let currentTab = store.getUiState('currentTab', 'dashboard');
let currentTabOptions = store.getUiState('currentTabOptions', {});

function closeMobileSidebar() {
  document.getElementById('app-sidebar')?.classList.remove('open');
  document.getElementById('sidebar-backdrop')?.classList.remove('show');
}

export function navigateToTab(tabName, options = {}, historyMode = 'push') {
  if (!TAB_META[tabName]) tabName = 'dashboard';
  if ((tabName === 'users' || tabName === 'sync') && store.isLoggedIn() && !store.isAdmin()) {
    tabName = 'dashboard';
    options = {};
  }
  currentTab = tabName;
  currentTabOptions = options || {};
  store.saveUiState('currentTab', currentTab);
  store.saveUiState('currentTabOptions', currentTabOptions);

  // Perbarui URL di address bar browser (misal: /dppk-rab/dashboard, /dppk-rab/dppk, /dppk-rab/rab)
  try {
    const targetUrl = buildUrlForRoute(currentTab, currentTabOptions);
    const currentFullUrl = `${window.location.pathname}${window.location.search}`;
    const stateObj = { tab: currentTab, options: currentTabOptions };
    if (historyMode === 'replace') {
      window.history.replaceState(stateObj, '', targetUrl);
    } else if (historyMode === 'push') {
      if (currentFullUrl !== targetUrl) {
        window.history.pushState(stateObj, '', targetUrl);
      } else {
        window.history.replaceState(stateObj, '', targetUrl);
      }
    }
  } catch (e) {}

  // Update active button di sidebar & mobile bottom bar
  document.querySelectorAll('.nav-item[data-tab], .mobile-nav-item[data-tab]').forEach(btn => {
    const isMatch = btn.getAttribute('data-tab') === tabName;
    btn.classList.toggle('active', isMatch);
  });

  // Tutup sidebar mobile jika terbuka
  closeMobileSidebar();

  // Update judul topbar & judul tab browser (document.title)
  const meta = TAB_META[tabName];
  const titleEl = document.getElementById('topbar-title');
  const subtitleEl = document.getElementById('topbar-subtitle');
  if (titleEl) titleEl.textContent = meta.title;
  if (subtitleEl) subtitleEl.textContent = meta.subtitle;
  updateDocumentPageTitle(currentTab, currentTabOptions);

  renderActiveTab();
}

function renderActiveTab() {
  const container = document.getElementById('app-view-container');
  if (!container) return;

  updateShellBadgesAndSyncStatus();
  updateDocumentPageTitle(currentTab, currentTabOptions);

  if (!store.isLoggedIn()) {
    renderLoginPage(() => {
      if ((currentTab === 'users' || currentTab === 'sync') && !store.isAdmin()) {
        currentTab = 'dashboard';
      }
      updateShellBadgesAndSyncStatus();
      navigateToTab(currentTab);
    });
    return;
  }

  if ((currentTab === 'users' || currentTab === 'sync') && !store.isAdmin()) {
    navigateToTab('dashboard');
    return;
  }

  try {
    switch (currentTab) {
      case 'dashboard':
        renderDashboardView(container, navigateToTab);
        break;
      case 'dppk':
        renderDppkView(container, navigateToTab, currentTabOptions);
        break;
      case 'rab':
        renderRabView(container, currentTabOptions, navigateToTab);
        break;
      case 'kalender':
        renderKalenderView(container, navigateToTab);
        break;
      case 'master':
        renderMasterDataView(container);
        break;
      case 'users':
        renderUsersView(container);
        break;
      case 'sync':
        renderSyncSettingsView(container);
        break;
      default:
        renderDashboardView(container, navigateToTab);
    }
  } catch (err) {
    console.error('Gagal me-render menu:', currentTab, err);
    container.innerHTML = `
      <div class="surface-card">
        <div class="card-body">
          <h3 class="card-title" style="color:var(--rose-600);">Terjadi Kesalahan Saat Memuat Menu</h3>
          <p class="text-muted" style="margin-top:6px;">${err.message || err}</p>
        </div>
      </div>
    `;
  }
}

function updateShellBadgesAndSyncStatus() {
  const dppkBadge = document.getElementById('nav-badge-dppk');
  const rabBadge = document.getElementById('nav-badge-rab');
  const usersBadge = document.getElementById('nav-badge-users');
  if (dppkBadge) dppkBadge.textContent = store.state.kegiatans.length;
  if (rabBadge) rabBadge.textContent = store.state.rabItems.length;
  if (usersBadge) usersBadge.textContent = store.getUsers().length;

  // Update info user login & role class (admin vs reader) + status batas waktu input (deadline-locked)
  const user = store.currentUser;
  const isReader = Boolean(user && user.role !== 'admin');
  const isDeadlineLocked = store.isDppkRabLocked();
  document.body.classList.toggle('role-reader', isReader);
  document.body.classList.toggle('deadline-locked', isDeadlineLocked);

  const userNameEl = document.getElementById('topbar-user-name');
  const userRoleEl = document.getElementById('topbar-user-role');
  if (userNameEl) userNameEl.textContent = user ? user.namaLengkap : 'Tamu';
  if (userRoleEl) {
    userRoleEl.textContent = user ? user.role.toUpperCase() : '-';
    userRoleEl.classList.toggle('is-reader', isReader);
  }

  const pill = document.getElementById('sync-status-pill');
  const text = document.getElementById('sync-status-text');
  if (!pill || !text) return;

  const status = store.settings.lastSyncStatus;
  pill.className = `sync-pill status-${status}`;

  if (status === 'synced') {
    text.textContent = 'Tersinkron Otomatis ke Sheet';
  } else if (status === 'syncing') {
    text.textContent = 'Menyimpan Otomatis ke Sheet...';
  } else if (status === 'unsynced') {
    text.textContent = 'Menyiapkan Simpan Otomatis...';
  } else if (status === 'error') {
    text.textContent = 'Gagal Sinkron (Klik Simpan Sheet)';
  } else {
    text.textContent = store.settings.gasWebAppUrl ? 'Auto-Sync Google Sheet Aktif' : 'Mode Lokal & Sheet';
  }
}

let inactivityCheckInterval = null;

function handleAutomaticSessionExpiry() {
  if (!store.isLoggedIn()) return;

  // Tutup seluruh modal dialog yang sedang terbuka agar layar bersih saat kembali ke halaman login
  document.querySelectorAll('.modal-overlay').forEach(el => el.remove());

  store.logout();
  updateShellBadgesAndSyncStatus();
  showToast('Sesi Anda telah berakhir karena tidak ada aktivitas selama 30 menit. Silakan login kembali.', 'info', 5500);
  renderLoginPage(() => {
    store.recordUserActivity(true);
    updateShellBadgesAndSyncStatus();
    navigateToTab(currentTab, currentTabOptions, 'replace');
  });
}

function initInactivitySessionMonitor() {
  // Jika saat browser dibuka kembali sesi sebelumnya sudah kedaluwarsa (> 30 menit tidak aktif)
  if (store.sessionExpiredOnStartup) {
    store.sessionExpiredOnStartup = false;
    setTimeout(() => {
      showToast('Sesi login sebelumnya telah berakhir (tidak ada aktivitas > 30 menit). Silakan masuk kembali.', 'info', 5000);
    }, 350);
  }

  const onUserActivity = () => {
    if (!store.isLoggedIn()) return;
    // Jika ternyata sudah melewati batas 30 menit saat user baru kembali menyentuh layar/mouse, langsung logout
    if (store.hasSessionTimedOut()) {
      handleAutomaticSessionExpiry();
      return;
    }
    store.recordUserActivity(false);
  };

  // Pantau aktivitas pengguna untuk mereset waktu timeout
  const activityEvents = ['mousedown', 'mousemove', 'keydown', 'scroll', 'touchstart', 'click', 'input'];
  activityEvents.forEach(evtName => {
    window.addEventListener(evtName, onUserActivity, { passive: true });
  });

  // Cek berkala setiap 15 detik apakah sesi sudah melewati 30 menit tanpa aktivitas
  if (inactivityCheckInterval) clearInterval(inactivityCheckInterval);
  inactivityCheckInterval = setInterval(() => {
    if (store.isLoggedIn() && store.hasSessionTimedOut()) {
      handleAutomaticSessionExpiry();
    }
  }, 15000);

  // Sinkronisasi status login/logout & aktivitas antar tab browser
  window.addEventListener('storage', (e) => {
    if (e.key === APP_CONFIG.storageKeys.authSession) {
      if (!e.newValue && store.isLoggedIn()) {
        // User logout atau sesi habis di tab lain
        document.querySelectorAll('.modal-overlay').forEach(el => el.remove());
        store.currentUser = null;
        updateShellBadgesAndSyncStatus();
        renderLoginPage(() => {
          store.recordUserActivity(true);
          updateShellBadgesAndSyncStatus();
          renderActiveTab();
        });
      }
    }
  });
}

function initApp() {
  initInactivitySessionMonitor();

  // Sidebar & Mobile Bottom Bar navigation links (native <a href> + SPA click interception)
  document.querySelectorAll('.nav-item[data-tab], .mobile-nav-item[data-tab]').forEach(link => {
    const target = link.getAttribute('data-tab');
    if (link.tagName === 'A' && target) {
      link.setAttribute('href', buildUrlForRoute(target));
    }

    link.addEventListener('click', (e) => {
      // Biarkan aksi bawaan browser berjalan (Open in new tab/window/split view via Ctrl/Cmd/Shift/Alt/Middle-click)
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
        return;
      }
      e.preventDefault();
      if (target === 'rab') {
        navigateToTab('rab', { mode: 'spreadsheet' });
      } else if (target === 'dppk') {
        navigateToTab('dppk', {});
      } else {
        navigateToTab(target, {});
      }
    });
  });

  // Tangani tombol Back / Forward bawaan browser (popstate)
  window.addEventListener('popstate', (event) => {
    if (event.state && event.state.tab) {
      navigateToTab(event.state.tab, event.state.options || {}, 'none');
    } else {
      const parsed = parseRouteFromLocation();
      navigateToTab(parsed.tab, parsed.options, 'none');
    }
  });

  // Desktop sidebar collapse toggle (<)
  document.getElementById('sidebar-collapse-toggle')?.addEventListener('click', () => {
    document.getElementById('app-shell')?.classList.toggle('sidebar-collapsed');
  });

  // Mobile sidebar toggle & backdrop click
  document.getElementById('mobile-menu-toggle')?.addEventListener('click', () => {
    const sidebar = document.getElementById('app-sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    const isOpen = sidebar?.classList.toggle('open');
    backdrop?.classList.toggle('show', Boolean(isOpen));
  });

  document.getElementById('sidebar-backdrop')?.addEventListener('click', () => {
    closeMobileSidebar();
  });

  // Mode Gelap / Terang Toggle
  document.getElementById('btn-toggle-darkmode')?.addEventListener('click', () => {
    const isDark = document.body.classList.toggle('dark-mode');
    const label = document.getElementById('darkmode-label');
    if (label) label.textContent = isDark ? 'Mode Terang' : 'Mode Gelap';
  });

  // Tombol Logout (Keluar)
  document.getElementById('btn-logout-user')?.addEventListener('click', () => {
    store.logout();
    showToast('Anda telah keluar dari sesi aplikasi.', 'info');
    renderLoginPage(() => {
      updateShellBadgesAndSyncStatus();
      renderActiveTab();
    });
  });

  // Klik chip user di topbar membuka menu Users (khusus Admin)
  document.getElementById('topbar-user-chip')?.addEventListener('click', () => {
    if (store.isAdmin()) {
      navigateToTab('users');
    }
  });

  // Tombol Refresh Halaman & Data di Topbar (Mempertahankan halaman & filter aktif)
  document.getElementById('btn-refresh-page')?.addEventListener('click', async () => {
    const iconEl = document.getElementById('icon-refresh-page');
    iconEl?.classList.add('is-spinning');
    try {
      if (store.settings.gasWebAppUrl) {
        if (store.hasAnyDirtyChanges() && store.isAdmin()) {
          // pushToGoogleSheets sudah otomatis melakukan Pull-Before-Push Smart Merge
          await pushToGoogleSheets();
        } else {
          await pullFromGoogleSheets({ clearDirty: true });
        }
      }
      renderActiveTab();
      showToast('Halaman & data berhasil diperbarui (posisi menu dan filter tetap terjaga)!', 'success', 2600);
    } catch (err) {
      renderActiveTab();
      showToast(err.message || 'Tampilan halaman berhasil di-refresh!', 'info', 2800);
    } finally {
      iconEl?.classList.remove('is-spinning');
    }
  });

  // Tombol Tarik dari Google Sheet di Topbar
  document.getElementById('btn-pull-sheet')?.addEventListener('click', async () => {
    try {
      showToast('Menarik data terbaru dari Google Spreadsheet...', 'info', 2200);
      const res = await pullFromGoogleSheets({ clearDirty: true });
      showToast(res.message, 'success');
      renderActiveTab();
    } catch (err) {
      showToast(err.message, 'error', 5000);
    }
  });

  // Tombol Simpan ke Google Sheet di Topbar
  document.getElementById('btn-push-sheet')?.addEventListener('click', async () => {
    if (!store.isAdmin()) {
      showToast('Hanya akun kategori Admin yang dapat menyimpan perubahan ke Google Sheet.', 'error');
      return;
    }
    if (!store.settings.gasWebAppUrl) {
      showToast('Pasang URL Web App Google Apps Script terlebih dahulu di menu "Pengaturan".', 'info', 4500);
      navigateToTab('sync');
      return;
    }
    try {
      showToast('Menyimpan perubahan ke Google Spreadsheet...', 'info', 2200);
      const res = await pushToGoogleSheets();
      showToast(res.message || 'Berhasil disimpan ke Google Spreadsheet!', 'success');
      updateShellBadgesAndSyncStatus();
    } catch (err) {
      showToast(err.message, 'error', 5000);
    }
  });

  // Subscribe ke perubahan store untuk memperbarui badge & memicu Auto-Sync ke Google Sheets
  store.subscribe((_state, settings) => {
    updateShellBadgesAndSyncStatus();
    if (settings.lastSyncStatus === 'unsynced' && settings.gasWebAppUrl && store.isAdmin()) {
      scheduleAutoPushToGoogleSheets(900);
    }
  });

  // Baca rute awal dari URL (misal /dppk-rab/dppk atau /dppk-rab/rab) atau state terakhir
  const initialRoute = parseRouteFromLocation();
  navigateToTab(initialRoute.tab, initialRoute.options, 'replace');

  // Sinkronisasi awal saat pertama kali dibuka jika URL Apps Script sudah terpasang:
  // SELALU tarik data terbaru dari Google Sheets terlebih dahulu dan lakukan Smart Merge
  // agar browser yang baru dibuka tidak pernah menimpa Google Sheets dengan snapshot lama dari localStorage!
  if (store.settings.gasWebAppUrl) {
    pullFromGoogleSheets({ clearDirty: false })
      .then(async () => {
        if (store.isLoggedIn()) {
          renderActiveTab();
          if (store.hasAnyDirtyChanges() && store.isAdmin()) {
            try {
              await pushToGoogleSheets();
              renderActiveTab();
            } catch (_) {}
          }
        } else {
          // Saat user masih di halaman login, cukup perbarui data & daftar users di latar belakang
          // tanpa me-render ulang form login agar ketikan username/password tidak ter-reset.
          updateShellBadgesAndSyncStatus();
        }
      })
      .catch(() => {});
  }

  // Auto-Refresh saat pengguna kembali ke tab browser (visibilitychange) apabila tidak sedang membuka modal form
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (store.isLoggedIn() && store.hasSessionTimedOut()) {
      handleAutomaticSessionExpiry();
      return;
    }
    if (!store.settings.gasWebAppUrl) return;
    // Jangan ganggu jika user sedang di halaman login atau membuka modal input/edit
    if (!store.isLoggedIn()) return;
    if (document.querySelector('.modal-overlay')) return;
    if (store.hasAnyDirtyChanges()) return;

    pullFromGoogleSheets({ clearDirty: false })
      .then(() => {
        const activeEl = document.activeElement;
        const isTypingInFilter = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');
        if (!isTypingInFilter && !document.querySelector('.modal-overlay')) {
          renderActiveTab();
        } else {
          updateShellBadgesAndSyncStatus();
        }
      })
      .catch(() => {});
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}

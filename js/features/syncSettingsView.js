/**
 * Fitur 5: Modul Pengaturan Aplikasi, Batas Waktu Input DPPK & RAB, dan Koneksi Google Sheets
 * - Pengaturan Batas Waktu Input/Edit/Ubah Perencanaan DPPK & RAB (Dikelola oleh Administrator Biktren)
 * - Konfigurasi Multi-User Read & Write Google Spreadsheet
 */

import { store } from '../state/store.js?v=202725';
import { pullFromGoogleSheets, pushToGoogleSheets } from '../services/googleSheetsService.js?v=202725';
import { openConfirmModal } from '../components/modal.js?v=202725';
import { showToast } from '../components/toast.js?v=202725';
import { escapeHtml } from '../utils/formatters.js?v=202725';

export function renderSyncSettingsView(container) {
  const settings = store.settings;
  const deadlineCfg = store.getInputDeadlineConfig();
  const deadlineStatus = store.getInputDeadlineStatus();
  const isSuperAdmin = store.isPrimarySuperAdmin();

  const statusBadgeHtml = !deadlineStatus.isActive
    ? `<span class="badge badge-emerald" style="font-size:12px; padding:5px 12px;">TERBUKA (TANPA BATAS WAKTU)</span>`
    : deadlineStatus.isLocked
      ? `<span class="badge" style="background:#ffe4e6; color:#be123c; border:1px solid #fecdd3; font-size:12px; padding:5px 12px; font-weight:800;">TERKUNCI (${deadlineStatus.reason === 'before_start' ? 'BELUM DIBUKA' : 'BATAS WAKTU BERAKHIR'})</span>`
      : `<span class="badge badge-emerald" style="font-size:12px; padding:5px 12px; font-weight:800;">AKTIF &bull; PERIODE INPUT SEDANG DIBUKA</span>`;

  container.innerHTML = `
    <!-- KARTU 1: PENGATURAN BATAS WAKTU INPUT / EDIT / UBAH PERENCANAAN DPPK & RAB -->
    <div class="surface-card" style="border:1.5px solid ${deadlineStatus.isLocked ? '#fda4af' : 'var(--primary-200)'};">
      <div class="card-header" style="background:${deadlineStatus.isLocked ? '#fff1f2' : 'var(--slate-50)'};">
        <div>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <h3 class="card-title">Batas Waktu Input / Edit / Ubah Perencanaan DPPK &amp; RAB</h3>
            <span class="badge badge-indigo" style="font-size:10.5px;">Otoritas: Administrator Biktren</span>
          </div>
          <p class="card-subtitle" style="margin-top:3px;">
            Atur jadwal pembukaan dan penutupan akses tambah, edit, maupun hapus data pada menu <strong>Data DPPK</strong> dan <strong>RAB &amp; Rincian</strong>.
          </p>
        </div>
        <div>
          ${statusBadgeHtml}
        </div>
      </div>

      <div class="card-body">
        <!-- Banner Status Real-time -->
        <div style="padding:13px 16px; border-radius:11px; margin-bottom:18px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; background:${deadlineStatus.isLocked ? '#fff1f2' : '#eff6ff'}; border:1px solid ${deadlineStatus.isLocked ? '#fecdd3' : '#bfdbfe'}; color:${deadlineStatus.isLocked ? '#9f1239' : '#1e40af'};">
          <div style="display:flex; align-items:center; gap:10px;">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              ${deadlineStatus.isLocked
                ? `<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>`
                : `<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>`
              }
            </svg>
            <div>
              <div style="font-weight:800; font-size:13.5px;">${escapeHtml(deadlineStatus.label)}</div>
              ${deadlineCfg.note ? `<div style="font-size:12px; margin-top:2px; opacity:0.9;">Catatan: <strong>${escapeHtml(deadlineCfg.note)}</strong></div>` : ''}
            </div>
          </div>
          ${deadlineCfg.updatedAt ? `
            <div class="text-xs" style="opacity:0.8;">
              Terakhir diatur oleh <strong>${escapeHtml(deadlineCfg.updatedBy || 'Administrator Biktren')}</strong>
            </div>
          ` : ''}
        </div>

        ${!isSuperAdmin ? `
          <div style="padding:12px 15px; border-radius:10px; background:#fffbeb; border:1px solid #fde68a; color:#92400e; font-size:12.5px; margin-bottom:14px; font-weight:600;">
            Hanya akun utama <strong>Administrator Biktren (@admin)</strong> yang dapat mengubah pengaturan batas waktu input perencanaan ini.
          </div>
        ` : ''}

        <div class="form-grid">
          <div class="form-group col-12">
            <label style="display:inline-flex; align-items:center; gap:10px; cursor:${isSuperAdmin ? 'pointer' : 'not-allowed'}; font-weight:700; font-size:13.5px; color:var(--slate-900); background:var(--slate-50); padding:10px 14px; border-radius:10px; border:1px solid var(--border-color);">
              <input
                type="checkbox"
                id="deadline-enabled"
                style="width:17px; height:17px; accent-color:var(--primary-600);"
                ${deadlineCfg.enabled ? 'checked' : ''}
                ${!isSuperAdmin ? 'disabled' : ''}
              />
              <span>Aktifkan Pembatasan Waktu Input / Edit / Ubah DPPK &amp; RAB</span>
            </label>
          </div>

          <div class="form-group col-6">
            <label class="form-label">Waktu Mulai Dibuka Input (Opsional)</label>
            <input
              type="datetime-local"
              id="deadline-start-at"
              class="form-control font-mono"
              value="${escapeHtml(deadlineCfg.startAt || '')}"
              ${!isSuperAdmin ? 'disabled' : ''}
            />
            <span class="form-hint">Kosongkan jika akses input langsung dibuka sejak sekarang.</span>
          </div>

          <div class="form-group col-6">
            <label class="form-label">Batas Akhir (Deadline) Penutupan Input/Edit *</label>
            <input
              type="datetime-local"
              id="deadline-end-at"
              class="form-control font-mono font-bold"
              value="${escapeHtml(deadlineCfg.endAt || '')}"
              ${!isSuperAdmin ? 'disabled' : ''}
            />
            <span class="form-hint">Setelah melewati tanggal &amp; jam ini, seluruh tombol Tambah/Edit/Hapus DPPK &amp; RAB otomatis terkunci.</span>
          </div>

          <div class="form-group col-12">
            <label class="form-label">Pesan / Keterangan Pengumuman Batas Waktu (Ditampilkan di DPPK &amp; RAB)</label>
            <input
              type="text"
              id="deadline-note"
              class="form-control"
              value="${escapeHtml(deadlineCfg.note || '')}"
              placeholder="Contoh: Batas akhir pengisian & revisi DPPK dan RAB Tahun Anggaran 2027"
              ${!isSuperAdmin ? 'disabled' : ''}
            />
          </div>

          ${isSuperAdmin ? `
            <div class="col-12" style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; padding-top:4px;">
              <div style="display:flex; gap:10px; flex-wrap:wrap;">
                <button type="button" id="btn-save-deadline-config" class="btn btn-primary">
                  Simpan Batas Waktu Perencanaan
                </button>
                ${deadlineCfg.enabled ? `
                  <button type="button" id="btn-disable-deadline-now" class="btn btn-secondary">
                    Buka Kunci / Nonaktifkan Batas Waktu
                  </button>
                ` : ''}
              </div>
              <span class="text-xs text-muted">Otomatis tersinkron ke Google Sheets (Sheet <code>MASTER</code>) untuk semua user.</span>
            </div>
          ` : ''}
        </div>
      </div>
    </div>

    <div class="surface-card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Konfigurasi Database Google Spreadsheet (Multi-User Read &amp; Write)</h3>
          <p class="card-subtitle">
            Hubungkan website GitHub Pages ini langsung ke Google Spreadsheet Anda agar setiap penambahan/perubahan DPPK &amp; RAB tersimpan di Google Sheets.
          </p>
        </div>
        <a href="${escapeHtml(settings.spreadsheetUrl)}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">
          Buka Google Sheet Anda &nearr;
        </a>
      </div>

      <div class="card-body">
        ${!isSuperAdmin ? `
          <div style="padding:12px 15px; border-radius:10px; background:#fffbeb; border:1px solid #fde68a; color:#92400e; font-size:12.5px; margin-bottom:14px; font-weight:600;">
            Konfigurasi ID Spreadsheet, URL Web App, dan Reset Data Awal hanya dapat diubah oleh akun utama <strong>Administrator Biktren (@admin)</strong>.
          </div>
        ` : ''}
        <div class="form-grid">
          <div class="form-group col-6">
            <label class="form-label">ID Google Spreadsheet</label>
            <input
              type="text"
              id="sync-sheet-id"
              class="form-control font-mono"
              value="${escapeHtml(settings.spreadsheetId)}"
              placeholder="10iq3XGGjIlgOYo08WsIVDma_EdIo_V4_3Mn8vlfrsyg"
              ${!isSuperAdmin ? 'disabled' : ''}
            />
            <span class="form-hint">Digunakan untuk menarik data langsung dari sheet <code>DPPK</code> &amp; <code>RAB</code>.</span>
          </div>

          <div class="form-group col-6">
            <label class="form-label">URL Web App Google Apps Script (Untuk Akses Tulis / Simpan Multi-User)</label>
            <input
              type="url"
              id="sync-gas-url"
              class="form-control font-mono"
              value="${escapeHtml(settings.gasWebAppUrl)}"
              placeholder="https://script.google.com/macros/s/AKfycb.../exec"
              ${!isSuperAdmin ? 'disabled' : ''}
            />
            <span class="form-hint">Tempel URL Web App dari menu <em>Extensions &rarr; Apps Script &rarr; Deploy</em> di Google Sheet Anda.</span>
          </div>

          <div class="col-12" style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; padding-top:8px;">
            <div style="display:flex; gap:10px; flex-wrap:wrap;">
              ${isSuperAdmin ? `
                <button type="button" id="btn-save-sync-config" class="btn btn-primary">
                  Simpan Konfigurasi Koneksi
                </button>
              ` : ''}
              <button type="button" id="btn-test-pull" class="btn btn-secondary">
                Tarik Data dari Google Sheet Sekarang
              </button>
              <button type="button" id="btn-test-push" class="btn btn-indigo">
                Kirim &amp; Tulis Data ke Google Sheet
              </button>
            </div>

            ${isSuperAdmin ? `
              <button type="button" id="btn-reset-seed" class="btn btn-ghost-danger btn-sm">
                Reset ke Data Awal Spreadsheet
              </button>
            ` : ''}
          </div>
        </div>
      </div>
    </div>

    <!-- PANDUAN PASANG APPS SCRIPT 1 MENIT -->
    <div class="surface-card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Panduan Mengaktifkan Akses Ubah Data (Write) di Google Sheet</h3>
          <p class="card-subtitle">
            Karena website akan di-hosting statis di <strong>GitHub Pages</strong>, Google mewajibkan jembatan <em>Apps Script Web App</em> pada spreadsheet agar website bisa menulis data tanpa ekspos API Key rahasia.
          </p>
        </div>
        <button type="button" id="btn-copy-gas-code" class="btn btn-primary btn-sm">
          Salin Kode Apps Script (Code.gs)
        </button>
      </div>
      <div class="card-body">
        <ol style="margin-left:18px; margin-bottom:16px; line-height:1.8; color:var(--slate-700); font-size:13.5px;">
          <li>Buka Google Spreadsheet Anda: <a href="${escapeHtml(settings.spreadsheetUrl)}" target="_blank" rel="noopener" style="color:var(--primary-600); font-weight:600;">Klik di sini untuk membuka Sheet</a>.</li>
          <li>Di menu atas Google Sheets, klik <strong>Extensions (Ekstensi)</strong> &rarr; <strong>Apps Script</strong>.</li>
          <li>Hapus kode bawaan di <code>Code.gs</code>, lalu klik tombol <strong>"Salin Kode Apps Script"</strong> di kanan atas dan tempel (Paste) ke editor Apps Script.</li>
          <li>Klik tombol <strong>Deploy</strong> (kanan atas) &rarr; <strong>New deployment (Deployment baru)</strong>.</li>
          <li>Pilih jenis <strong>Web app</strong>:
            <ul style="margin-left:18px;">
              <li><strong>Execute as</strong>: <code>Me (Email Anda)</code></li>
              <li><strong>Who has access</strong>: <code>Anyone (Siapa saja)</code></li>
            </ul>
          </li>
          <li>Klik <strong>Deploy</strong>, salin <strong>Web App URL</strong> (berakhiran <code>/exec</code>), lalu tempelkan pada kolom <strong>URL Web App Google Apps Script</strong> di atas dan klik <strong>Simpan Konfigurasi Koneksi</strong>.</li>
        </ol>

        <div class="code-preview-box" id="gas-code-display">Memuat kode google-apps-script/Code.gs...</div>
      </div>
    </div>
  `;

  // Load isi file google-apps-script/Code.gs untuk ditampilkan
  fetch('./google-apps-script/Code.gs')
    .then(r => r.text())
    .then(code => {
      const codeBox = container.querySelector('#gas-code-display');
      if (codeBox) codeBox.textContent = code;
    })
    .catch(() => {});

  // Event Simpan Pengaturan Batas Waktu Input DPPK & RAB
  container.querySelector('#btn-save-deadline-config')?.addEventListener('click', () => {
    if (!store.isPrimarySuperAdmin()) {
      showToast('Hanya Administrator Biktren yang dapat mengubah batas waktu perencanaan!', 'error');
      return;
    }
    const enabled = Boolean(container.querySelector('#deadline-enabled')?.checked);
    const startAt = container.querySelector('#deadline-start-at')?.value || '';
    const endAt = container.querySelector('#deadline-end-at')?.value || '';
    const note = container.querySelector('#deadline-note')?.value || '';

    if (enabled && !endAt && !startAt) {
      showToast('Pilih minimal Tanggal & Jam Batas Akhir (Deadline) terlebih dahulu!', 'error');
      return;
    }
    if (enabled && startAt && endAt && new Date(startAt).getTime() >= new Date(endAt).getTime()) {
      showToast('Waktu Mulai harus lebih awal daripada Batas Akhir (Deadline)!', 'error');
      return;
    }

    store.setInputDeadlineConfig({ enabled, startAt, endAt, note });
    const latestStatus = store.getInputDeadlineStatus();
    showToast(
      enabled
        ? `Batas waktu berhasil disimpan (${latestStatus.isLocked ? 'Akses Input/Edit Terkunci' : 'Periode Input Terbuka'})!`
        : 'Pembatasan waktu dinonaktifkan (Akses Input/Edit DPPK & RAB Terbuka).',
      'success'
    );
    renderSyncSettingsView(container);
  });

  container.querySelector('#btn-disable-deadline-now')?.addEventListener('click', () => {
    if (!store.isPrimarySuperAdmin()) return;
    const current = store.getInputDeadlineConfig();
    store.setInputDeadlineConfig({
      ...current,
      enabled: false
    });
    showToast('Batas waktu dinonaktifkan. Akses input/edit DPPK & RAB kembali dibuka!', 'info');
    renderSyncSettingsView(container);
  });

  container.querySelector('#btn-save-sync-config')?.addEventListener('click', () => {
    if (!store.isPrimarySuperAdmin()) {
      showToast('Hanya Administrator Biktren yang dapat mengubah konfigurasi koneksi!', 'error');
      return;
    }
    const sheetId = container.querySelector('#sync-sheet-id').value.trim();
    const gasUrl = container.querySelector('#sync-gas-url').value.trim();

    store.settings.spreadsheetId = sheetId || '10iq3XGGjIlgOYo08WsIVDma_EdIo_V4_3Mn8vlfrsyg';
    store.settings.gasWebAppUrl = gasUrl;
    store.saveSettings();
    showToast('Konfigurasi koneksi Google Sheets berhasil disimpan!', 'success');
  });

  container.querySelector('#btn-test-pull')?.addEventListener('click', async () => {
    try {
      showToast('Menghubungi Google Spreadsheet...', 'info', 2000);
      const res = await pullFromGoogleSheets({ clearDirty: true });
      showToast(res.message, 'success');
      renderSyncSettingsView(container);
    } catch (err) {
      showToast(err.message, 'error', 5000);
    }
  });

  container.querySelector('#btn-test-push')?.addEventListener('click', async () => {
    try {
      if (store.isPrimarySuperAdmin()) {
        const gasUrl = container.querySelector('#sync-gas-url')?.value.trim();
        if (gasUrl) {
          store.settings.gasWebAppUrl = gasUrl;
          store.saveSettings();
        }
      }

      showToast('Menggabungkan & menyimpan data terbaru ke Google Sheets...', 'info', 2000);
      const res = await pushToGoogleSheets();
      showToast(res.message || 'Data berhasil ditulis ke Google Sheets!', 'success');
      renderSyncSettingsView(container);
    } catch (err) {
      showToast(err.message, 'error', 5500);
    }
  });

  container.querySelector('#btn-reset-seed')?.addEventListener('click', () => {
    if (!store.isPrimarySuperAdmin()) {
      showToast('Hanya Administrator Biktren yang dapat me-reset data!', 'error');
      return;
    }
    openConfirmModal({
      title: 'Reset Seluruh Data Perencanaan?',
      messageHtml: 'Apakah Anda yakin ingin me-reset seluruh data DPPK & RAB kembali ke kondisi kosong awal?',
      targetName: `${store.state.programs.length} Program • ${store.state.kegiatans.length} Kegiatan • ${store.state.rabItems.length} Item RAB`,
      warningText: 'Perhatian: Tindakan ini akan mengosongkan data DPPK dan RAB saat ini.',
      confirmText: 'Ya, Reset Data',
      onConfirm: () => {
        store.resetToSeedData();
        showToast('Data berhasil di-reset ke data awal!', 'info');
        renderSyncSettingsView(container);
      }
    });
  });

  container.querySelector('#btn-copy-gas-code')?.addEventListener('click', () => {
    const codeBox = container.querySelector('#gas-code-display');
    if (codeBox && navigator.clipboard) {
      navigator.clipboard.writeText(codeBox.textContent);
      showToast('Kode Google Apps Script berhasil disalin ke Clipboard!', 'success');
    }
  });
}

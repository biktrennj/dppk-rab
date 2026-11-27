/**
 * Fitur 5: Modul Koneksi & Sinkronisasi Google Sheets (Multi-User Cloud Database)
 * Memungkinkan website yang di-deploy di GitHub Pages membaca dan mengubah isi Google Sheets
 * secara langsung (2 arah) oleh banyak pengguna.
 */

import { store } from '../state/store.js?v=202716';
import { pullFromGoogleSheets, pushToGoogleSheets } from '../services/googleSheetsService.js?v=202716';
import { openConfirmModal } from '../components/modal.js?v=202716';
import { showToast } from '../components/toast.js?v=202716';
import { escapeHtml } from '../utils/formatters.js?v=202716';

export function renderSyncSettingsView(container) {
  const settings = store.settings;

  container.innerHTML = `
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
        <div class="form-grid">
          <div class="form-group col-6">
            <label class="form-label">ID Google Spreadsheet</label>
            <input
              type="text"
              id="sync-sheet-id"
              class="form-control font-mono"
              value="${escapeHtml(settings.spreadsheetId)}"
              placeholder="10iq3XGGjIlgOYo08WsIVDma_EdIo_V4_3Mn8vlfrsyg"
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
            />
            <span class="form-hint">Tempel URL Web App dari menu <em>Extensions &rarr; Apps Script &rarr; Deploy</em> di Google Sheet Anda.</span>
          </div>

          <div class="col-12" style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; padding-top:8px;">
            <div style="display:flex; gap:10px; flex-wrap:wrap;">
              <button type="button" id="btn-save-sync-config" class="btn btn-primary">
                Simpan Konfigurasi Koneksi
              </button>
              <button type="button" id="btn-test-pull" class="btn btn-secondary">
                Tarik Data dari Google Sheet Sekarang
              </button>
              <button type="button" id="btn-test-push" class="btn btn-indigo">
                Kirim &amp; Tulis Data ke Google Sheet
              </button>
            </div>

            <button type="button" id="btn-reset-seed" class="btn btn-ghost-danger btn-sm">
              Reset ke Data Awal Spreadsheet
            </button>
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

  container.querySelector('#btn-save-sync-config')?.addEventListener('click', () => {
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
      const res = await pullFromGoogleSheets();
      showToast(res.message, 'success');
      renderSyncSettingsView(container);
    } catch (err) {
      showToast(err.message, 'error', 5000);
    }
  });

  container.querySelector('#btn-test-push')?.addEventListener('click', async () => {
    try {
      const gasUrl = container.querySelector('#sync-gas-url').value.trim();
      store.settings.gasWebAppUrl = gasUrl;
      store.saveSettings();

      showToast('Menyimpan data DPPK & RAB ke Google Sheets...', 'info', 2000);
      const res = await pushToGoogleSheets();
      showToast(res.message || 'Data berhasil ditulis ke Google Sheets!', 'success');
    } catch (err) {
      showToast(err.message, 'error', 5500);
    }
  });

  container.querySelector('#btn-reset-seed')?.addEventListener('click', () => {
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

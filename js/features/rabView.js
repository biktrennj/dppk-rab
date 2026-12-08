/**
 * Fitur 3: Modul RAB (Rencana Anggaran Belanja)
 * Memiliki 2 Tampilan Tabel Utama di menu RAB:
 * 1. TAMPILAN 1 (DEFAULT): Tabel RAB Spreadsheet (Tanggal Pelaksanaan dikelompokkan berdasarkan kuantitas dalam satu kolom).
 * 2. TAMPILAN 2: Tabel RAB Rincian Per Tanggal (Setiap tanggal pelaksanaan dirinci menjadi baris tersendiri).
 *
 * Sedangkan tampilan "Detail Per Waktu Pelaksanaan (Per Kegiatan)" berada di bawah menu Data DPPK (`renderDppkKegiatanDetailSection`)
 * sehingga klik "N Item RAB" di DPPK tetap berada di menu Data DPPK dan tombol Back kembali ke Tabel Utama DPPK.
 */

import { store } from '../state/store.js?v=202732';
import { formatRupiah, formatNumber, formatDateIndo, escapeHtml } from '../utils/formatters.js?v=202732';
import { openModal, openConfirmModal } from '../components/modal.js?v=202732';
import { openKatalogPickerModal } from '../components/katalogPickerModal.js?v=202732';
import { showToast } from '../components/toast.js?v=202732';
import { downloadCsvFile } from '../services/googleSheetsService.js?v=202732';

const BULAN_OPTIONS = [
  { value: '01', label: 'Januari' },
  { value: '02', label: 'Februari' },
  { value: '03', label: 'Maret' },
  { value: '04', label: 'April' },
  { value: '05', label: 'Mei' },
  { value: '06', label: 'Juni' },
  { value: '07', label: 'Juli' },
  { value: '08', label: 'Agustus' },
  { value: '09', label: 'September' },
  { value: '10', label: 'Oktober' },
  { value: '11', label: 'November' },
  { value: '12', label: 'Desember' }
];

let rabViewState = store.getUiState('rabViewState', {
  mode: 'default', // 'default' (1. Tabel RAB Spreadsheet) | 'per_tanggal' (2. Rincian Per Tanggal)
  selectedKegiatanId: '',
  filterSatker: '',
  filterSubSatker: '',
  filterKepengurusan: '', // '' | 'Putra' | 'Putri'
  filterBulan: '',        // '' | '01'..'12'
  filterAnggaran: '',     // '' | 'Beranggaran' | 'Non Anggaran'
  filterKegiatanId: '',
  search: ''
});
if (rabViewState.mode === 'detail_waktu') {
  rabViewState.mode = 'default';
}

/**
 * Mengecek apakah sebuah item RAB atau kegiatan pada baris RAB cocok dengan 6 filter utama
 */
function matchesRabRowFilter(row, isPerDateMode = false) {
  // 1. Kepengurusan (Putra / Putri)
  if (rabViewState.filterKepengurusan) {
    const kep = store.getKepengurusanBySatker(row.satker);
    if (kep !== rabViewState.filterKepengurusan) return false;
  }

  // 2. Satuan Kerja
  if (rabViewState.filterSatker && row.satker !== rabViewState.filterSatker) return false;

  // 3. Sub Satuan Kerja
  if (rabViewState.filterSubSatker && row.subSatker !== rabViewState.filterSubSatker) return false;

  // 4. Kegiatan Spesifik (jika dipilih dari sub-filter kegiatan)
  if (rabViewState.filterKegiatanId && row.kegiatanId !== rabViewState.filterKegiatanId) return false;

  // 5. Bulan Pelaksanaan
  if (rabViewState.filterBulan) {
    if (isPerDateMode && row.dateIso) {
      const parts = String(row.dateIso).split('-');
      if (parts.length < 2 || parts[1] !== rabViewState.filterBulan) return false;
    } else if (Array.isArray(row.groupDatesIso) && row.groupDatesIso.length > 0) {
      const hasMonth = row.groupDatesIso.some(d => {
        const parts = String(d).split('-');
        return parts.length >= 2 && parts[1] === rabViewState.filterBulan;
      });
      if (!hasMonth) return false;
    } else {
      const rabItem = store.state.rabItems.find(it => it.id === row.rabId);
      const computed = rabItem ? store.computeRabItem(rabItem) : null;
      const activeDates = computed ? computed.activeAllocations.map(a => a.date) : [];
      const hasMonth = activeDates.some(d => {
        const parts = String(d).split('-');
        return parts.length >= 2 && parts[1] === rabViewState.filterBulan;
      });
      if (!hasMonth) return false;
    }
  }

  // 6. Status Anggaran (Beranggaran / Non Anggaran)
  const rowJumlah = Number(row.jumlah) || 0;
  if (rabViewState.filterAnggaran === 'Beranggaran' && rowJumlah <= 0) return false;
  if (rabViewState.filterAnggaran === 'Non Anggaran' && rowJumlah > 0) return false;

  // 7. Pencarian Teks
  if (rabViewState.search) {
    const q = rabViewState.search.trim().toLowerCase();
    const match =
      (row.itemBelanja || '').toLowerCase().includes(q) ||
      (row.kegiatan || '').toLowerCase().includes(q) ||
      (row.program || '').toLowerCase().includes(q) ||
      (row.satker || '').toLowerCase().includes(q) ||
      (row.subSatker || '').toLowerCase().includes(q) ||
      (row.tanggal || '').toLowerCase().includes(q);
    if (!match) return false;
  }

  return true;
}

/**
 * Menghitung metrik 3 Kartu Shape KPI (Total Program, Total Kegiatan, Total Anggaran)
 * berdasarkan filter yang sedang aktif di menu RAB
 */
function computeRabShapeMetrics(filteredRows) {
  // Jika filter adalah Non Anggaran, kita juga menghitung kegiatan di DPPK yang belum punya RAB (0 rupiah)
  if (rabViewState.filterAnggaran === 'Non Anggaran') {
    const nonBudgetKegs = store.state.kegiatans.filter(k => {
      if (rabViewState.filterKepengurusan && store.getKepengurusanBySatker(k.satker) !== rabViewState.filterKepengurusan) return false;
      if (rabViewState.filterSatker && k.satker !== rabViewState.filterSatker) return false;
      if (rabViewState.filterSubSatker && k.subSatker !== rabViewState.filterSubSatker) return false;
      if (rabViewState.filterKegiatanId && k.id !== rabViewState.filterKegiatanId) return false;
      if (rabViewState.filterBulan) {
        const hasMonth = (k.tanggalList || []).some(d => String(d).split('-')[1] === rabViewState.filterBulan);
        if (!hasMonth) return false;
      }
      if (rabViewState.search) {
        const q = rabViewState.search.trim().toLowerCase();
        const prog = store.state.programs.find(p => p.id === k.programId);
        const match =
          (k.nama || '').toLowerCase().includes(q) ||
          (prog?.nama || '').toLowerCase().includes(q) ||
          (k.satker || '').toLowerCase().includes(q) ||
          (k.subSatker || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return store.getAnggaranKegiatan(k.id) <= 0;
    });
    const uniqueProgs = new Set(nonBudgetKegs.map(k => k.programId).filter(Boolean));
    return {
      totalProgram: uniqueProgs.size,
      totalKegiatan: nonBudgetKegs.length,
      totalAnggaran: 0
    };
  }

  // Untuk Semua Anggaran atau Beranggaran
  if (!rabViewState.filterAnggaran && !rabViewState.search) {
    // Hitung total program & kegiatan di DPPK yang cocok dengan filter Satker/SubSatker/Kepengurusan/Bulan
    const matchedKegs = store.state.kegiatans.filter(k => {
      if (rabViewState.filterKepengurusan && store.getKepengurusanBySatker(k.satker) !== rabViewState.filterKepengurusan) return false;
      if (rabViewState.filterSatker && k.satker !== rabViewState.filterSatker) return false;
      if (rabViewState.filterSubSatker && k.subSatker !== rabViewState.filterSubSatker) return false;
      if (rabViewState.filterKegiatanId && k.id !== rabViewState.filterKegiatanId) return false;
      if (rabViewState.filterBulan) {
        const hasMonth = (k.tanggalList || []).some(d => String(d).split('-')[1] === rabViewState.filterBulan);
        if (!hasMonth) return false;
      }
      return true;
    });
    const uniqueProgs = new Set(matchedKegs.map(k => k.programId).filter(Boolean));
    const hasFilter = Boolean(
      rabViewState.filterKepengurusan ||
      rabViewState.filterSatker ||
      rabViewState.filterSubSatker ||
      rabViewState.filterKegiatanId ||
      rabViewState.filterBulan
    );
    const totalProgram = hasFilter ? uniqueProgs.size : store.state.programs.length;
    const totalAnggaran = filteredRows.reduce((sum, r) => sum + (Number(r.jumlah) || 0), 0);
    return {
      totalProgram,
      totalKegiatan: matchedKegs.length,
      totalAnggaran
    };
  }

  const uniqueKegIds = new Set(filteredRows.map(r => r.kegiatanId).filter(Boolean));
  const uniqueProgs = new Set(filteredRows.map(r => r.program).filter(Boolean));
  const totalAnggaran = filteredRows.reduce((sum, r) => sum + (Number(r.jumlah) || 0), 0);

  return {
    totalProgram: uniqueProgs.size,
    totalKegiatan: uniqueKegIds.size,
    totalAnggaran
  };
}

export function renderRabView(container, options = {}, navigateToTab = null) {
  if (options.mode === 'per_tanggal') {
    rabViewState.mode = 'per_tanggal';
  } else if (options.mode === 'spreadsheet' || options.mode === 'default') {
    rabViewState.mode = 'default';
  }
  if (rabViewState.mode !== 'default' && rabViewState.mode !== 'per_tanggal') {
    rabViewState.mode = 'default';
  }
  store.saveUiState('rabViewState', rabViewState);

  const { rabSummaryRows, rabPerDateRows } = store.buildSheetExportPayload();
  const dlStatus = store.getInputDeadlineStatus();
  const deadlineBannerHtml = dlStatus.isActive ? `
    <div class="deadline-banner-alert ${dlStatus.isLocked ? 'is-locked' : 'is-open'}">
      <div style="display:flex; align-items:center; gap:10px;">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
          ${dlStatus.isLocked
            ? `<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>`
            : `<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>`
          }
        </svg>
        <div>
          <div style="font-weight:800;">${escapeHtml(dlStatus.label)}</div>
          ${dlStatus.config?.note ? `<div style="font-size:11.5px; opacity:0.9; margin-top:1px;">${escapeHtml(dlStatus.config.note)}</div>` : ''}
        </div>
      </div>
    </div>
  ` : '';

  container.innerHTML = `
    ${deadlineBannerHtml}
    <!-- SWITCHER 2 TAMPILAN RAB -->
    <div class="surface-card" style="margin-bottom:16px;">
      <div style="padding:13px 20px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; background:var(--slate-50);">
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span class="text-xs font-bold" style="color:var(--slate-600); text-transform:uppercase; margin-right:4px;">Pilih Tampilan RAB:</span>

          <button
            type="button"
            class="btn btn-sm ${rabViewState.mode === 'default' ? 'btn-primary' : 'btn-secondary'}"
            data-switch-rab-mode="default"
          >
            1. Tabel RAB Spreadsheet (${rabSummaryRows.length} Baris)
          </button>

          <button
            type="button"
            class="btn btn-sm ${rabViewState.mode === 'per_tanggal' ? 'btn-primary' : 'btn-secondary'}"
            data-switch-rab-mode="per_tanggal"
          >
            2. Tabel Rincian Per Tanggal (${rabPerDateRows.length} Baris)
          </button>
        </div>

        <div style="display:flex; align-items:center; gap:8px;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-export-rab-active-csv">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            <span>Unduh CSV Tampilan Ini</span>
          </button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-top-add-rab">
            + Tambah Item RAB
          </button>
        </div>
      </div>
    </div>

    <!-- CONTAINER ISI TAMPILAN AKTIF -->
    <div id="rab-active-mode-mount"></div>
  `;

  // Bind switcher 2 tampilan
  container.querySelectorAll('[data-switch-rab-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      rabViewState.mode = btn.getAttribute('data-switch-rab-mode');
      renderRabView(container, {}, navigateToTab);
    });
  });

  // Tombol + Tambah Item RAB
  container.querySelector('#btn-top-add-rab')?.addEventListener('click', () => {
    if (store.isDppkRabLocked()) {
      showToast(store.getInputDeadlineStatus().label, 'error');
      return;
    }
    const defaultKeg = rabViewState.filterKegiatanId;
    openRabModal(null, defaultKeg, () => renderRabView(container, {}, navigateToTab));
  });

  // Tombol Unduh CSV sesuai tampilan yang sedang dibuka
  container.querySelector('#btn-export-rab-active-csv')?.addEventListener('click', () => {
    const headers = [
      'NO', 'SATUAN KERJA', 'SUB SATUAN KERJA', 'PROGRAM', 'KEGIATAN',
      'Tanggal Pelaksanaan', 'ITEM BELANJA', 'KUANTITAS JML', 'KUANTITAS KET',
      'FREKUENSI JML', 'FREKUENSI KET', 'VOLUME', 'HARGA SATUAN', 'JUMLAH'
    ];
    const sourceRows = rabViewState.mode === 'per_tanggal' ? rabPerDateRows : rabSummaryRows;
    const rows = sourceRows.map(r => [
      r.no, r.satker, r.subSatker, r.program, r.kegiatan,
      r.tanggal, r.itemBelanja, r.kuantitasJml, r.kuantitasKet,
      r.frekuensiJml, r.frekuensiKet, r.volume, r.hargaSatuan, r.jumlah
    ]);
    const fname = rabViewState.mode === 'per_tanggal'
      ? 'RAB_Rincian_Per_Tanggal_2027.csv'
      : 'RAB_Spreadsheet_2027.csv';
    downloadCsvFile(fname, headers, rows);
    showToast(`File ${fname} berhasil diunduh!`, 'success');
  });

  const mountEl = container.querySelector('#rab-active-mode-mount');
  if (rabViewState.mode === 'per_tanggal') {
    renderView2RincianPerTanggal(mountEl, container, rabPerDateRows, navigateToTab);
  } else {
    renderView1DefaultSpreadsheet(mountEl, container, rabSummaryRows, navigateToTab);
  }
}

/**
 * ============================================================================
 * TAMPILAN 1 (DEFAULT): TABEL RAB SPREADSHEET
 * Tanggal pelaksanaan jadi satu kolom ("15 April 2027, 15 Agustus 2027, 15 Oktober 2027")
 * ============================================================================
 */
function renderView1DefaultSpreadsheet(mountEl, rootContainer, rabSummaryRows, navigateToTab = null) {
  const satkerList = store.getSatkerList(rabViewState.filterKepengurusan);
  if (rabViewState.filterSatker && !satkerList.some(s => s.nama === rabViewState.filterSatker)) {
    rabViewState.filterSatker = '';
    rabViewState.filterSubSatker = '';
  }
  const subSatkerOptions = rabViewState.filterSatker
    ? store.getSubSatkerList(rabViewState.filterSatker, rabViewState.filterKepengurusan)
    : [];
  if (!rabViewState.filterSatker || (rabViewState.filterSubSatker && !subSatkerOptions.includes(rabViewState.filterSubSatker))) {
    rabViewState.filterSubSatker = '';
  }
  store.saveUiState('rabViewState', rabViewState);
  const kegiatans = store.state.kegiatans.filter(k => {
    if (rabViewState.filterKepengurusan && store.getKepengurusanBySatker(k.satker) !== rabViewState.filterKepengurusan) return false;
    if (rabViewState.filterSatker && k.satker !== rabViewState.filterSatker) return false;
    if (rabViewState.filterSubSatker && k.subSatker !== rabViewState.filterSubSatker) return false;
    return true;
  });

  const filteredRows = rabSummaryRows.filter(r => matchesRabRowFilter(r, false));
  const totalFiltered = filteredRows.reduce((sum, r) => sum + r.jumlah, 0);
  const shapeMetrics = computeRabShapeMetrics(filteredRows);

  mountEl.innerHTML = `
    ${renderTopFilterAndShapesHtml(satkerList, subSatkerOptions, shapeMetrics)}

    <div class="surface-card">
      <div class="card-header">
        <div>
          <h3 class="card-title">1. Tabel RAB Spreadsheet (Tanggal Pelaksanaan Gabung Satu Kolom)</h3>
          <p class="card-subtitle">
            Menampilkan 1 baris per item belanja kegiatan dengan daftar tanggal pelaksanaan berada dalam satu kolom (contoh: <em>15 April 2027, 15 Agustus 2027, 15 Oktober 2027</em>).
          </p>
        </div>
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <select id="rab-main-kegiatan" class="form-control form-control-sm" style="max-width:300px;">
            <option value="">Semua Kegiatan (${kegiatans.length})</option>
            ${kegiatans.map(k => `<option value="${k.id}" ${rabViewState.filterKegiatanId === k.id ? 'selected' : ''}>${escapeHtml(k.nama)}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th rowspan="2" style="width:45px;" class="text-center">NO</th>
              <th rowspan="2" style="width:135px;">SATUAN KERJA</th>
              <th rowspan="2" style="width:160px;">SUB SATUAN KERJA</th>
              <th rowspan="2" style="width:170px;">PROGRAM</th>
              <th rowspan="2" style="min-width:210px;">KEGIATAN</th>
              <th rowspan="2" style="min-width:210px;">Tanggal Pelaksanaan</th>
              <th rowspan="2" style="width:160px;">ITEM BELANJA</th>
              <th colspan="2" class="text-center">KUANTITAS</th>
              <th colspan="2" class="text-center">FREKUENSI</th>
              <th rowspan="2" style="width:80px;" class="text-center">VOLUME</th>
              <th rowspan="2" style="width:125px;" class="text-right">HARGA SATUAN</th>
              <th rowspan="2" style="width:140px;" class="text-right">JUMLAH</th>
              <th rowspan="2" style="width:120px;" class="text-center">AKSI</th>
            </tr>
            <tr>
              <th style="width:60px;" class="text-center">JML</th>
              <th style="width:80px;" class="text-center">KET</th>
              <th style="width:60px;" class="text-center">JML</th>
              <th style="width:75px;" class="text-center">KET</th>
            </tr>
          </thead>
          <tbody>
            ${filteredRows.length === 0 ? `
              <tr>
                <td colspan="15" class="text-center" style="padding:38px; color:var(--text-muted);">
                  Belum ada rincian item RAB. Klik <strong>+ Tambah Item RAB</strong> untuk mulai mengisi anggaran.
                </td>
              </tr>
            ` : filteredRows.map((r, idx) => `
              <tr>
                <td class="text-center font-mono">${idx + 1}</td>
                <td>${escapeHtml(r.satker)}</td>
                <td>${escapeHtml(r.subSatker)}</td>
                <td class="text-xs">${escapeHtml(r.program)}</td>
                <td>
                  <div class="font-bold" style="color:var(--slate-900);">${escapeHtml(r.kegiatan)}</div>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs"
                    data-jump-detail-waktu="${r.kegiatanId}"
                    style="padding:2px 6px; margin-top:4px; color:#0284c7; font-weight:700;"
                  >
                    Detail Per Waktu &rarr;
                  </button>
                </td>
                <td>
                  <div style="font-size:12.5px; color:var(--slate-800); line-height:1.45;">
                    ${escapeHtml(r.tanggal)}
                  </div>
                </td>
                <td class="font-bold">${escapeHtml(r.itemBelanja)}</td>
                <td class="text-center font-mono font-bold">${formatNumber(r.kuantitasJml)}</td>
                <td class="text-center">${escapeHtml(r.kuantitasKet)}</td>
                <td class="text-center font-mono font-bold">${formatNumber(r.frekuensiJml)}</td>
                <td class="text-center">${escapeHtml(r.frekuensiKet)}</td>
                <td class="text-center font-mono font-bold" style="background:var(--slate-50);">${formatNumber(r.volume)}</td>
                <td class="text-right font-mono">${formatRupiah(r.hargaSatuan)}</td>
                <td class="text-right font-mono font-bold" style="color:var(--primary-700); background:var(--slate-50);">
                  ${formatRupiah(r.jumlah)}
                </td>
                <td class="text-center">
                  <div style="display:flex; gap:4px; justify-content:center;">
                    <button type="button" class="btn btn-secondary btn-xs" data-edit-rab="${r.rabId}">Edit</button>
                    <button
                      type="button"
                      class="btn btn-ghost-danger btn-xs"
                      data-del-rab-group="${r.rabId}"
                      data-group-dates="${escapeHtml((r.groupDatesIso || []).join(','))}"
                      data-group-tanggal-label="${escapeHtml(r.tanggal)}"
                      title="${r.totalGroupsForItem > 1 ? `Hapus kelompok tanggal (${r.tanggal})` : 'Hapus item RAB'}"
                    >&times;</button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
          <tfoot>
            <tr style="background:var(--slate-100); font-weight:800;">
              <td colspan="13" class="text-right">TOTAL ANGGARAN RAB</td>
              <td class="text-right font-mono" style="color:var(--primary-800); font-size:14px;">${formatRupiah(totalFiltered)}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  `;

  bindCommonFilterEvents(mountEl, rootContainer, navigateToTab);
}

/**
 * ============================================================================
 * TAMPILAN 2: TABEL RINCIAN PER TANGGAL
 * Setiap tanggal pelaksanaan dipecah menjadi baris tersendiri
 * ============================================================================
 */
function renderView2RincianPerTanggal(mountEl, rootContainer, rabPerDateRows, navigateToTab = null) {
  const satkerList = store.getSatkerList(rabViewState.filterKepengurusan);
  if (rabViewState.filterSatker && !satkerList.some(s => s.nama === rabViewState.filterSatker)) {
    rabViewState.filterSatker = '';
    rabViewState.filterSubSatker = '';
  }
  const subSatkerOptions = rabViewState.filterSatker
    ? store.getSubSatkerList(rabViewState.filterSatker, rabViewState.filterKepengurusan)
    : [];
  if (!rabViewState.filterSatker || (rabViewState.filterSubSatker && !subSatkerOptions.includes(rabViewState.filterSubSatker))) {
    rabViewState.filterSubSatker = '';
  }
  store.saveUiState('rabViewState', rabViewState);
  const kegiatans = store.state.kegiatans.filter(k => {
    if (rabViewState.filterKepengurusan && store.getKepengurusanBySatker(k.satker) !== rabViewState.filterKepengurusan) return false;
    if (rabViewState.filterSatker && k.satker !== rabViewState.filterSatker) return false;
    if (rabViewState.filterSubSatker && k.subSatker !== rabViewState.filterSubSatker) return false;
    return true;
  });

  const filteredRows = rabPerDateRows.filter(r => matchesRabRowFilter(r, true));
  const totalFiltered = filteredRows.reduce((sum, r) => sum + r.jumlah, 0);
  const shapeMetrics = computeRabShapeMetrics(filteredRows);

  mountEl.innerHTML = `
    ${renderTopFilterAndShapesHtml(satkerList, subSatkerOptions, shapeMetrics)}

    <div class="surface-card">
      <div class="card-header">
        <div>
          <h3 class="card-title">2. Tabel RAB Rincian Per Tanggal Pelaksanaan</h3>
          <p class="card-subtitle">
            Setiap waktu/tanggal pelaksanaan dirinci menjadi baris tersendiri (Frekuensi = 1 Kali per baris tanggal).
          </p>
        </div>
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <select id="rab-main-kegiatan" class="form-control form-control-sm" style="max-width:300px;">
            <option value="">Semua Kegiatan (${kegiatans.length})</option>
            ${kegiatans.map(k => `<option value="${k.id}" ${rabViewState.filterKegiatanId === k.id ? 'selected' : ''}>${escapeHtml(k.nama)}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th rowspan="2" style="width:45px;" class="text-center">NO</th>
              <th rowspan="2" style="width:135px;">SATUAN KERJA</th>
              <th rowspan="2" style="width:160px;">SUB SATUAN KERJA</th>
              <th rowspan="2" style="width:170px;">PROGRAM</th>
              <th rowspan="2" style="min-width:210px;">KEGIATAN</th>
              <th rowspan="2" style="width:160px;">Tanggal Pelaksanaan</th>
              <th rowspan="2" style="width:160px;">ITEM BELANJA</th>
              <th colspan="2" class="text-center">KUANTITAS</th>
              <th colspan="2" class="text-center">FREKUENSI</th>
              <th rowspan="2" style="width:80px;" class="text-center">VOLUME</th>
              <th rowspan="2" style="width:125px;" class="text-right">HARGA SATUAN</th>
              <th rowspan="2" style="width:140px;" class="text-right">JUMLAH</th>
              <th rowspan="2" style="width:120px;" class="text-center">AKSI</th>
            </tr>
            <tr>
              <th style="width:60px;" class="text-center">JML</th>
              <th style="width:80px;" class="text-center">KET</th>
              <th style="width:60px;" class="text-center">JML</th>
              <th style="width:75px;" class="text-center">KET</th>
            </tr>
          </thead>
          <tbody>
            ${filteredRows.length === 0 ? `
              <tr>
                <td colspan="15" class="text-center" style="padding:38px; color:var(--text-muted);">
                  Belum ada baris rincian tanggal RAB.
                </td>
              </tr>
            ` : filteredRows.map((r, idx) => `
              <tr>
                <td class="text-center font-mono">${idx + 1}</td>
                <td>${escapeHtml(r.satker)}</td>
                <td>${escapeHtml(r.subSatker)}</td>
                <td class="text-xs">${escapeHtml(r.program)}</td>
                <td class="font-bold">${escapeHtml(r.kegiatan)}</td>
                <td><span class="badge badge-indigo">${escapeHtml(r.tanggal)}</span></td>
                <td class="font-bold">${escapeHtml(r.itemBelanja)}</td>
                <td class="text-center font-mono font-bold">${formatNumber(r.kuantitasJml)}</td>
                <td class="text-center">${escapeHtml(r.kuantitasKet)}</td>
                <td class="text-center font-mono font-bold">${formatNumber(r.frekuensiJml)}</td>
                <td class="text-center">${escapeHtml(r.frekuensiKet)}</td>
                <td class="text-center font-mono font-bold" style="background:var(--slate-50);">${formatNumber(r.volume)}</td>
                <td class="text-right font-mono">${formatRupiah(r.hargaSatuan)}</td>
                <td class="text-right font-mono font-bold" style="color:var(--primary-700); background:var(--slate-50);">
                  ${formatRupiah(r.jumlah)}
                </td>
                <td class="text-center">
                  <div style="display:flex; gap:4px; justify-content:center;">
                    <button type="button" class="btn btn-secondary btn-xs" data-edit-rab="${r.rabId}">Edit</button>
                    <button
                      type="button"
                      class="btn btn-ghost-danger btn-xs"
                      data-uncheck-date-rab="${r.rabId}"
                      data-date-iso="${r.dateIso}"
                      title="Hapus item pada tanggal ini"
                    >&times;</button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
          <tfoot>
            <tr style="background:var(--slate-100); font-weight:800;">
              <td colspan="13" class="text-right">TOTAL ANGGARAN RAB</td>
              <td class="text-right font-mono" style="color:var(--primary-800); font-size:14px;">${formatRupiah(totalFiltered)}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  `;

  bindCommonFilterEvents(mountEl, rootContainer, navigateToTab);
}

function renderTopFilterAndShapesHtml(satkerList, subSatkerOptions, shapeMetrics) {
  const hasActiveFilter = Boolean(
    rabViewState.search.trim() ||
    rabViewState.filterSatker ||
    rabViewState.filterSubSatker ||
    rabViewState.filterKepengurusan ||
    rabViewState.filterBulan ||
    rabViewState.filterAnggaran ||
    rabViewState.filterKegiatanId
  );

  return `
    <!-- TOP FILTER CARD (6 FILTER SESUAI DESAIN GAMBAR) -->
    <div class="top-filter-card">
      <div class="top-filter-grid ${hasActiveFilter ? 'has-reset-btn' : ''}">
        <!-- 1. Cari data... -->
        <div class="filter-input-wrap">
          <span class="filter-input-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          </span>
          <input
            type="search"
            id="rab-main-search"
            class="form-control"
            placeholder="Cari data..."
            value="${escapeHtml(rabViewState.search)}"
          />
        </div>

        <!-- 2. Semua Satuan Kerja -->
        <div class="filter-input-wrap">
          <span class="filter-input-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="2" width="16" height="20" rx="2" ry="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01"/><path d="M16 6h.01"/><path d="M12 6h.01"/><path d="M12 10h.01"/><path d="M12 14h.01"/><path d="M16 10h.01"/><path d="M16 14h.01"/><path d="M8 10h.01"/><path d="M8 14h.01"/></svg>
          </span>
          <select id="rab-main-satker" class="form-control">
            <option value="">Semua Satuan Kerja</option>
            ${satkerList.map(s => `<option value="${escapeHtml(s.nama)}" ${rabViewState.filterSatker === s.nama ? 'selected' : ''}>${escapeHtml(s.nama)}</option>`).join('')}
          </select>
        </div>

        <!-- 3. Sub Satuan Kerja (Child dari Satuan Kerja — Strict Parent-Child) -->
        <div class="filter-input-wrap">
          <span class="filter-input-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
          </span>
          <select
            id="rab-main-subsatker"
            class="form-control"
            ${!rabViewState.filterSatker ? 'disabled title="Pilih Satuan Kerja terlebih dahulu"' : ''}
          >
            ${!rabViewState.filterSatker
              ? `<option value="">Pilih Satuan Kerja dahulu...</option>`
              : `<option value="">Semua Sub Satuan Kerja (${subSatkerOptions.length})</option>
                 ${subSatkerOptions.map(sub => `<option value="${escapeHtml(sub)}" ${rabViewState.filterSubSatker === sub ? 'selected' : ''}>${escapeHtml(sub)}</option>`).join('')}`
            }
          </select>
        </div>

        <!-- 4. Semua Kepengurusan (Putra / Putri) -->
        <div class="filter-input-wrap">
          <span class="filter-input-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><polyline points="16 11 18 13 22 9"/></svg>
          </span>
          <select id="rab-main-kepengurusan" class="form-control">
            <option value="">Semua Kepengurusan</option>
            <option value="Putra" ${rabViewState.filterKepengurusan === 'Putra' ? 'selected' : ''}>Putra</option>
            <option value="Putri" ${rabViewState.filterKepengurusan === 'Putri' ? 'selected' : ''}>Putri</option>
          </select>
        </div>

        <!-- 5. Semua Bulan -->
        <div class="filter-input-wrap">
          <span class="filter-input-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          </span>
          <select id="rab-main-bulan" class="form-control">
            <option value="">Semua Bulan</option>
            ${BULAN_OPTIONS.map(b => `<option value="${b.value}" ${rabViewState.filterBulan === b.value ? 'selected' : ''}>${b.label}</option>`).join('')}
          </select>
        </div>

        <!-- 6. Semua Anggaran (Beranggaran / Non Anggaran) -->
        <div class="filter-input-wrap">
          <span class="filter-input-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>
          </span>
          <select id="rab-main-anggaran" class="form-control">
            <option value="">Semua Anggaran</option>
            <option value="Beranggaran" ${rabViewState.filterAnggaran === 'Beranggaran' ? 'selected' : ''}>Beranggaran</option>
            <option value="Non Anggaran" ${rabViewState.filterAnggaran === 'Non Anggaran' ? 'selected' : ''}>Non Anggaran</option>
          </select>
        </div>

        ${hasActiveFilter ? `
          <button type="button" class="btn-filter-reset" id="rab-main-reset" title="Reset semua filter">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
            <span>Reset</span>
          </button>
        ` : ''}
      </div>
    </div>

    <!-- 3 SHAPE KPI CARDS (BIRU: TOTAL PROGRAM | HIJAU: TOTAL KEGIATAN | ORANYE: TOTAL ANGGARAN) -->
    <div class="shape-kpi-grid">
      <div class="shape-kpi-card shape-blue">
        <div>
          <div class="shape-kpi-label">TOTAL PROGRAM</div>
          <div class="shape-kpi-value">${formatNumber(shapeMetrics.totalProgram)}</div>
        </div>
        <div class="shape-kpi-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>
        </div>
      </div>

      <div class="shape-kpi-card shape-green">
        <div>
          <div class="shape-kpi-label">TOTAL KEGIATAN</div>
          <div class="shape-kpi-value">${formatNumber(shapeMetrics.totalKegiatan)}</div>
        </div>
        <div class="shape-kpi-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
        </div>
      </div>

      <div class="shape-kpi-card shape-orange">
        <div>
          <div class="shape-kpi-label">TOTAL ANGGARAN</div>
          <div class="shape-kpi-value">${formatRupiah(shapeMetrics.totalAnggaran)}</div>
        </div>
        <div class="shape-kpi-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/></svg>
        </div>
      </div>
    </div>
  `;
}

function bindCommonFilterEvents(mountEl, rootContainer, navigateToTab = null) {
  mountEl.querySelector('#rab-main-search')?.addEventListener('input', (e) => {
    rabViewState.search = e.target.value;
    const pos = e.target.selectionStart;
    renderRabView(rootContainer, {}, navigateToTab);
    const inputAfter = rootContainer.querySelector('#rab-main-search');
    if (inputAfter) {
      inputAfter.focus();
      try { inputAfter.setSelectionRange(pos, pos); } catch (_) {}
    }
  });

  mountEl.querySelector('#rab-main-satker')?.addEventListener('change', (e) => {
    rabViewState.filterSatker = e.target.value;
    rabViewState.filterSubSatker = '';
    rabViewState.filterKegiatanId = '';
    renderRabView(rootContainer, {}, navigateToTab);
  });

  mountEl.querySelector('#rab-main-subsatker')?.addEventListener('change', (e) => {
    rabViewState.filterSubSatker = e.target.value;
    rabViewState.filterKegiatanId = '';
    renderRabView(rootContainer, {}, navigateToTab);
  });

  mountEl.querySelector('#rab-main-kepengurusan')?.addEventListener('change', (e) => {
    rabViewState.filterKepengurusan = e.target.value;
    if (rabViewState.filterSatker && rabViewState.filterKepengurusan) {
      const kep = store.getKepengurusanBySatker(rabViewState.filterSatker);
      if (kep !== rabViewState.filterKepengurusan) {
        rabViewState.filterSatker = '';
        rabViewState.filterSubSatker = '';
        rabViewState.filterKegiatanId = '';
      }
    }
    renderRabView(rootContainer, {}, navigateToTab);
  });

  mountEl.querySelector('#rab-main-bulan')?.addEventListener('change', (e) => {
    rabViewState.filterBulan = e.target.value;
    renderRabView(rootContainer, {}, navigateToTab);
  });

  mountEl.querySelector('#rab-main-anggaran')?.addEventListener('change', (e) => {
    rabViewState.filterAnggaran = e.target.value;
    renderRabView(rootContainer, {}, navigateToTab);
  });

  mountEl.querySelector('#rab-main-reset')?.addEventListener('click', () => {
    rabViewState.search = '';
    rabViewState.filterSatker = '';
    rabViewState.filterSubSatker = '';
    rabViewState.filterKepengurusan = '';
    rabViewState.filterBulan = '';
    rabViewState.filterAnggaran = '';
    rabViewState.filterKegiatanId = '';
    renderRabView(rootContainer, {}, navigateToTab);
  });

  mountEl.querySelector('#rab-main-kegiatan')?.addEventListener('change', (e) => {
    rabViewState.filterKegiatanId = e.target.value;
    renderRabView(rootContainer, {}, navigateToTab);
  });

  mountEl.querySelectorAll('[data-jump-detail-waktu]').forEach(btn => {
    btn.addEventListener('click', () => {
      const kegId = btn.getAttribute('data-jump-detail-waktu');
      if (typeof navigateToTab === 'function') {
        navigateToTab('dppk', { detailKegiatanId: kegId });
      }
    });
  });

  mountEl.querySelectorAll('[data-edit-rab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const rabId = btn.getAttribute('data-edit-rab');
      const item = store.state.rabItems.find(r => r.id === rabId);
      if (item) openRabModal(item, item.kegiatanId, () => renderRabView(rootContainer, {}, navigateToTab));
    });
  });

  mountEl.querySelectorAll('[data-del-rab-group]').forEach(btn => {
    btn.addEventListener('click', () => {
      const rabId = btn.getAttribute('data-del-rab-group');
      const groupDatesRaw = btn.getAttribute('data-group-dates') || '';
      const groupTanggalLabel = btn.getAttribute('data-group-tanggal-label') || '';
      const groupDatesList = groupDatesRaw.split(',').map(s => s.trim()).filter(Boolean);

      const item = store.state.rabItems.find(r => r.id === rabId);
      if (!item) return;
      const computed = store.computeRabItem(item);
      const remainingActiveCount = computed.activeAllocations.filter(a => !groupDatesList.includes(a.date)).length;

      if (remainingActiveCount === 0) {
        openConfirmModal({
          title: 'Hapus Item Belanja RAB?',
          messageHtml: 'Apakah Anda yakin ingin menghapus item belanja ini dari Rencana Anggaran Belanja?',
          targetName: escapeHtml(item.itemBelanja),
          subDetail: `${escapeHtml(computed.kegiatanNama)} • Total ${formatRupiah(computed.totalSetahun)}`,
          warningText: 'Item belanja ini akan dihapus dari seluruh jadwal pelaksanaan kegiatan terkait.',
          confirmText: 'Ya, Hapus Item RAB',
          onConfirm: () => {
            store.deleteRabItem(rabId);
            showToast('Item RAB berhasil dihapus!', 'info');
            renderRabView(rootContainer, {}, navigateToTab);
          }
        });
      } else {
        openConfirmModal({
          title: 'Hapus Kelompok Tanggal RAB?',
          messageHtml: `Hapus kelompok jadwal <strong>${escapeHtml(groupTanggalLabel)}</strong> dari item belanja ini?`,
          targetName: escapeHtml(item.itemBelanja),
          subDetail: `${escapeHtml(computed.kegiatanNama)} • Jadwal lain pada item ini tetap dipertahankan`,
          confirmText: 'Ya, Hapus Jadwal Ini',
          onConfirm: () => {
            for (const dIso of groupDatesList) {
              store.updateRabItemDateAllocation(rabId, dIso, { enabled: false });
            }
            showToast(`Kelompok jadwal (${groupTanggalLabel}) berhasil dihapus!`, 'info');
            renderRabView(rootContainer, {}, navigateToTab);
          }
        });
      }
    });
  });

  mountEl.querySelectorAll('[data-del-rab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const rabId = btn.getAttribute('data-del-rab');
      const item = store.state.rabItems.find(r => r.id === rabId);
      if (!item) return;
      const computed = store.computeRabItem(item);
      openConfirmModal({
        title: 'Hapus Item Belanja RAB?',
        messageHtml: 'Apakah Anda yakin ingin menghapus item belanja ini dari Rencana Anggaran Belanja?',
        targetName: escapeHtml(item.itemBelanja),
        subDetail: `${escapeHtml(computed.kegiatanNama)} • Total ${formatRupiah(computed.totalSetahun)}`,
        warningText: 'Item belanja ini akan dihapus dari seluruh jadwal pelaksanaan kegiatan terkait.',
        confirmText: 'Ya, Hapus Item RAB',
        onConfirm: () => {
          store.deleteRabItem(rabId);
          showToast('Item RAB berhasil dihapus!', 'info');
          renderRabView(rootContainer, {}, navigateToTab);
        }
      });
    });
  });

  mountEl.querySelectorAll('[data-uncheck-date-rab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const rabId = btn.getAttribute('data-uncheck-date-rab');
      const dateIso = btn.getAttribute('data-date-iso');
      const item = store.state.rabItems.find(r => r.id === rabId);
      if (!item) return;
      const computed = store.computeRabItem(item);
      if (computed.activeAllocations.length <= 1) {
        openConfirmModal({
          title: 'Hapus Item Belanja RAB?',
          messageHtml: `Tanggal ${formatDateIndo(dateIso, false)} adalah satu-satunya jadwal aktif pada item ini. Hapus item belanja dari RAB?`,
          targetName: escapeHtml(item.itemBelanja),
          subDetail: `${escapeHtml(computed.kegiatanNama)} • ${formatRupiah(computed.totalSetahun)}`,
          confirmText: 'Ya, Hapus Item',
          onConfirm: () => {
            store.deleteRabItem(rabId);
            showToast('Item RAB berhasil dihapus!', 'info');
            renderRabView(rootContainer, {}, navigateToTab);
          }
        });
      } else {
        store.updateRabItemDateAllocation(rabId, dateIso, { enabled: false });
        showToast(`Baris tanggal ${formatDateIndo(dateIso, false)} dihapus!`, 'info');
        renderRabView(rootContainer, {}, navigateToTab);
      }
    });
  });
}

/**
 * ============================================================================
 * SUB-HALAMAN DETAIL RINCIAN BELANJA PER WAKTU PELAKSANAAN (MILIK MENU DPPK)
 * Menampilkan Tombol Kembali ke Tabel DPPK, Tabel Info Kegiatan, Rekap Setahun, & Kartu Biru Per Waktu
 * ============================================================================
 */
function findKegiatanByIdentifier(kegiatans, identifier) {
  if (!identifier) return null;
  const raw = String(identifier).trim();
  const norm = raw.toLowerCase();
  return (
    kegiatans.find(k => k.id === raw) ||
    kegiatans.find(k => String(k.kode || '').trim().toLowerCase() === norm) ||
    kegiatans.find(k => String(k.nama || '').trim().toLowerCase() === norm) ||
    kegiatans.find(k => norm.includes(String(k.kode || '').trim().toLowerCase().replace('.', '-'))) ||
    null
  );
}

/**
 * Builder bersama untuk konten Detail Kegiatan & Rincian RAB (Metadata + Rekap Setahun + Kartu Per Waktu).
 * Digunakan bersama oleh:
 * 1. Halaman Detail Item RAB (readOnly = false)
 * 2. Popup Detail Klik 2 Kali di menu DPPK (readOnly = true, 100% identik tanpa kontrol edit/hapus/tambah RAB)
 */
function buildKegiatanDetailBodyHtml(keg, { readOnly = false, cardHeaderHtml = '' } = {}) {
  const prog = store.state.programs.find(p => p.id === keg.programId);
  const items = store.getRabItemsByKegiatan(keg.id);
  const totalSetahunKegiatan = items.reduce((sum, item) => sum + item.totalSetahun, 0);
  const sortedDates = [...(keg.tanggalList || [])].sort();
  const rekapColCount = readOnly ? 7 : 8;

  return `
    <div class="surface-card">
      ${cardHeaderHtml}

      <!-- TABEL METADATA KEGIATAN -->
      <div class="table-responsive">
        <table class="keg-meta-table">
          <tbody>
            <tr>
              <th>Satuan Kerja</th>
              <td>${escapeHtml(keg.satker)}</td>
            </tr>
            <tr>
              <th>Sub Satuan Kerja</th>
              <td>${escapeHtml(keg.subSatker)}</td>
            </tr>
            <tr>
              <th>Program</th>
              <td>${escapeHtml(prog ? prog.nama : '-')}</td>
            </tr>
            <tr>
              <th>Kegiatan</th>
              <td class="font-bold" style="color:var(--slate-900);">${escapeHtml(keg.nama)}</td>
            </tr>
            <tr>
              <th>Waktu Pelaksanaan</th>
              <td>
                <div style="display:flex; flex-direction:column; gap:4px;">
                  ${sortedDates.length === 0
                    ? `<span class="text-xs text-muted">Belum ada jadwal pelaksanaan.</span>`
                    : sortedDates.map(d => `
                      <div style="color:#2563eb; font-weight:600; font-size:12.5px; display:flex; align-items:center; gap:6px;">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                        <span>${formatDateIndo(d, false)}</span>
                      </div>
                    `).join('')
                  }
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- HEADER REKAP SETAHUN (& TOMBOL + RINCIAN BELANJA JIKA BUKAN READ-ONLY) -->
      <div style="padding:14px 20px; border-top:1px solid var(--border-color); border-bottom:1px solid var(--border-color); background:var(--slate-50); display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px;">
        <div style="display:flex; align-items:center; gap:10px;">
          ${readOnly ? '' : `
            <button type="button" class="btn btn-primary btn-sm" id="btn-detail-add-rab">
              + RINCIAN BELANJA
            </button>
          `}
          <span class="text-xs ${readOnly ? 'font-bold' : 'text-muted'}" ${readOnly ? 'style="color:var(--slate-700); text-transform:uppercase; letter-spacing:0.03em;"' : ''}>
            Rekapitulasi Belanja Setahun (${sortedDates.length} Waktu Pelaksanaan)
          </span>
        </div>
        <span class="badge badge-emerald">${items.length} Item Belanja</span>
      </div>

      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:48px;" class="text-center">#</th>
              <th>NAMA</th>
              <th style="width:130px;">JENIS</th>
              <th style="width:140px;" class="text-center">QTY SETAHUN</th>
              <th style="width:120px;" class="text-center">SATUAN</th>
              <th style="width:160px;" class="text-right">BIAYA SATUAN</th>
              <th style="width:175px;" class="text-right">TOTAL SETAHUN</th>
              ${readOnly ? '' : `<th style="width:125px;" class="text-center">AKSI</th>`}
            </tr>
          </thead>
          <tbody>
            ${items.length === 0 ? `
              <tr>
                <td colspan="${rekapColCount}" class="text-center" style="padding:32px; color:var(--text-muted);">
                  ${readOnly
                    ? 'Belum ada rincian belanja untuk kegiatan ini.'
                    : 'Belum ada rincian belanja untuk kegiatan ini. Klik tombol <strong>+ RINCIAN BELANJA</strong> di atas.'
                  }
                </td>
              </tr>
            ` : items.map((item, idx) => `
              <tr>
                <td class="text-center font-mono">${idx + 1}</td>
                <td>
                  <div class="font-bold" style="color:var(--slate-900);">${escapeHtml(item.itemBelanja)}</div>
                  <div class="text-xs text-muted" style="margin-top:2px;">
                    ${escapeHtml(item.tanggalGabungan)}
                  </div>
                </td>
                <td>${escapeHtml(item.jenisBelanja)}</td>
                <td class="text-center font-mono font-bold" style="font-size:13.5px;">${formatNumber(item.qtySetahun)}</td>
                <td class="text-center">${escapeHtml(item.kuantitasKet)}</td>
                <td class="text-right font-mono">${formatRupiah(item.hargaSatuan)}</td>
                <td class="text-right font-mono font-bold" style="color:var(--primary-700);">${formatRupiah(item.totalSetahun)}</td>
                ${readOnly ? '' : `
                  <td class="text-center">
                    <div style="display:flex; gap:5px; justify-content:center;">
                      <button type="button" class="btn btn-secondary btn-xs" data-edit-rab="${item.id}">Edit</button>
                      <button type="button" class="btn btn-ghost-danger btn-xs" data-del-rab="${item.id}">&times;</button>
                    </div>
                  </td>
                `}
              </tr>
            `).join('')}
          </tbody>
          <tfoot>
            <tr style="background:var(--slate-100); font-weight:800;">
              <td colspan="6" class="text-right">TOTAL SETAHUN</td>
              <td class="text-right font-mono" style="color:var(--primary-800); font-size:14.5px;">${formatRupiah(totalSetahunKegiatan)}</td>
              ${readOnly ? '' : `<td></td>`}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>

    <!-- KARTU BIRU DETAIL PER WAKTU PELAKSANAAN -->
    <div style="margin-top:26px;">
      <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:14px;">
        <h3 style="font-size:14.5px; font-weight:800; color:#1d4ed8; letter-spacing:0.03em; text-transform:uppercase;">
          DETAIL PER WAKTU PELAKSANAAN (${sortedDates.length} WAKTU)
        </h3>
      </div>

      <div class="per-waktu-timeline">
        ${sortedDates.length === 0 ? `
          <div class="surface-card">
            <div class="card-body text-center text-muted" style="padding:24px; font-size:13px;">
              Belum ada tanggal pelaksanaan yang ditentukan untuk kegiatan ini.
            </div>
          </div>
        ` : sortedDates.map((dateIso, dateIdx) => {
          const activeItemsForDate = items
            .map(item => {
              const alloc = item.dateAllocations.find(a => a.date === dateIso);
              if (!alloc || !alloc.enabled || Number(alloc.qty) <= 0) return null;
              const qty = Number(alloc.qty);
              const subtotal = qty * item.hargaSatuan;
              return {
                ...item,
                dateQty: qty,
                dateSubtotal: subtotal
              };
            })
            .filter(Boolean);

          const totalForDate = activeItemsForDate.reduce((sum, it) => sum + it.dateSubtotal, 0);

          return `
            <div class="per-waktu-row">
              <div class="per-waktu-number">${dateIdx + 1}</div>
              <div class="per-waktu-card">
                <div class="per-waktu-card-header">
                  <span>Tanggal ${formatDateIndo(dateIso, false)}</span>
                  <span style="font-size:12px; opacity:0.9;">${activeItemsForDate.length} Item &bull; ${formatRupiah(totalForDate)}</span>
                </div>
                <div class="table-responsive">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th style="width:48px;" class="text-center">#</th>
                        <th>NAMA</th>
                        <th style="width:130px;">JENIS</th>
                        <th style="width:120px;" class="text-center">QTY</th>
                        <th style="width:120px;" class="text-center">SATUAN</th>
                        <th style="width:160px;" class="text-right">BIAYA SATUAN</th>
                        <th style="width:170px;" class="text-right">TOTAL</th>
                        ${readOnly ? '' : `<th style="width:110px;" class="text-center">AKSI</th>`}
                      </tr>
                    </thead>
                    <tbody>
                      ${activeItemsForDate.length === 0 ? `
                        <tr>
                          <td colspan="${rekapColCount}" class="text-center" style="padding:18px; color:var(--text-muted); font-size:12.5px;">
                            Belum ada item belanja pada tanggal ini.
                          </td>
                        </tr>
                      ` : activeItemsForDate.map((it, itemIdx) => `
                        <tr>
                          <td class="text-center font-mono">${itemIdx + 1}</td>
                          <td class="font-bold">${escapeHtml(it.itemBelanja)}</td>
                          <td>${escapeHtml(it.jenisBelanja)}</td>
                          <td class="text-center font-mono font-bold">${formatNumber(it.dateQty)}</td>
                          <td class="text-center">${escapeHtml(it.kuantitasKet)}</td>
                          <td class="text-right font-mono">${formatRupiah(it.hargaSatuan)}</td>
                          <td class="text-right font-mono font-bold">${formatRupiah(it.dateSubtotal)}</td>
                          ${readOnly ? '' : `
                            <td class="text-center">
                              <div style="display:flex; gap:4px; justify-content:center;">
                                <button type="button" class="btn btn-secondary btn-xs" data-edit-rab="${it.id}">Ubah</button>
                                <button
                                  type="button"
                                  class="btn btn-ghost-danger btn-xs"
                                  data-uncheck-date-rab="${it.id}"
                                  data-date-iso="${dateIso}"
                                  title="Hapus dari tanggal ini"
                                >&times;</button>
                              </div>
                            </td>
                          `}
                        </tr>
                      `).join('')}
                    </tbody>
                    <tfoot>
                      <tr style="background:var(--slate-100); font-weight:800;">
                        <td colspan="6" class="text-right">TOTAL</td>
                        <td class="text-right font-mono" style="color:var(--slate-900);">${formatRupiah(totalForDate)}</td>
                        ${readOnly ? '' : `<td></td>`}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

/**
 * Popup Detail Kegiatan & Rincian RAB (Read-Only) saat klik 2 kali baris Kegiatan di menu DPPK.
 * Tampilan 100% identik dengan halaman klik 'X Item RAB', tanpa tombol tambah/edit/hapus RAB.
 */
export function openKegiatanDetailModal(kegiatanId, { onBackToProgram = null } = {}) {
  const keg = findKegiatanByIdentifier(store.state.kegiatans, kegiatanId);
  if (!keg) {
    showToast('Data kegiatan tidak ditemukan.', 'error');
    return;
  }

  const bodyHtml = buildKegiatanDetailBodyHtml(keg, { readOnly: true });
  const topBarHtml = onBackToProgram
    ? `
      <div class="detail-readonly-banner">
        <span>Mode Lihat Detail (Read-Only) &mdash; Rincian RAB tidak dapat diubah dari popup ini.</span>
        <button type="button" class="btn btn-secondary btn-xs" id="btn-keg-detail-back-prog">
          &larr; Kembali ke Detail Program
        </button>
      </div>
    `
    : `
      <div class="detail-readonly-banner">
        <span>Mode Lihat Detail (Read-Only) &mdash; Rincian RAB tidak dapat diubah dari popup ini.</span>
      </div>
    `;

  openModal({
    title: escapeHtml(keg.nama),
    subtitle: 'Data DPPK &rsaquo; Detail Rincian Belanja &amp; Waktu Pelaksanaan',
    size: 'xl',
    hideConfirm: true,
    cancelText: 'Tutup',
    contentHtml: `${topBarHtml}${bodyHtml}`,
    onMount: (overlay) => {
      if (typeof onBackToProgram === 'function') {
        overlay.querySelector('#btn-keg-detail-back-prog')?.addEventListener('click', () => {
          onBackToProgram();
        });
      }
    }
  });
}

export function renderDppkKegiatanDetailSection(mountEl, selectedKegiatanId, { onBackToDppk, onSelectKegiatan, onRefreshView }) {
  const kegiatans = store.state.kegiatans;
  if (kegiatans.length === 0) {
    mountEl.innerHTML = `
      <div class="surface-card">
        <div class="card-body text-center" style="padding:42px;">
          Belum ada Kegiatan di DPPK. Tambahkan Program &amp; Kegiatan terlebih dahulu.
        </div>
      </div>
    `;
    return;
  }

  const keg = findKegiatanByIdentifier(kegiatans, selectedKegiatanId) || kegiatans[0];

  const dlStatus = store.getInputDeadlineStatus();
  const deadlineBannerHtml = dlStatus.isActive ? `
    <div class="deadline-banner-alert ${dlStatus.isLocked ? 'is-locked' : 'is-open'}">
      <div style="display:flex; align-items:center; gap:10px;">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
          ${dlStatus.isLocked
            ? `<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>`
            : `<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>`
          }
        </svg>
        <div>
          <div style="font-weight:800;">${escapeHtml(dlStatus.label)}</div>
          ${dlStatus.config?.note ? `<div style="font-size:11.5px; opacity:0.9; margin-top:1px;">${escapeHtml(dlStatus.config.note)}</div>` : ''}
        </div>
      </div>
    </div>
  ` : '';

  const cardHeaderHtml = `
    <div class="card-header" style="background:var(--slate-50);">
      <div>
        <div class="text-xs text-muted">Data DPPK &rsaquo; <strong>Detail Rincian Belanja &amp; Waktu Pelaksanaan</strong></div>
        <h3 class="card-title" style="margin-top:2px;">${escapeHtml(keg.nama)}</h3>
      </div>

      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
        <label class="text-xs font-bold">Pilih Kegiatan:</label>
        <select id="rab-detail-kegiatan-switcher" class="form-control form-control-sm" style="max-width:360px; font-weight:600;">
          ${kegiatans.map(k => `
            <option value="${k.id}" ${k.id === keg.id ? 'selected' : ''}>
              ${escapeHtml(k.nama)} (${(k.tanggalList || []).length} Jadwal)
            </option>
          `).join('')}
        </select>
      </div>
    </div>
  `;

  mountEl.innerHTML = `
    ${deadlineBannerHtml}
    <div style="margin-bottom:14px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px;">
      <button type="button" class="btn btn-secondary btn-sm" id="btn-back-to-dppk-table" style="font-weight:700;">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
        <span>Kembali ke Tabel Data DPPK</span>
      </button>
      <div class="text-xs text-muted">
        Data DPPK &rsaquo; Detail Rincian RAB &amp; Waktu Pelaksanaan Kegiatan
      </div>
    </div>

    ${buildKegiatanDetailBodyHtml(keg, { readOnly: false, cardHeaderHtml })}
  `;

  const triggerRefresh = () => {
    if (typeof onRefreshView === 'function') onRefreshView();
  };

  mountEl.querySelector('#btn-back-to-dppk-table')?.addEventListener('click', () => {
    if (typeof onBackToDppk === 'function') onBackToDppk();
  });

  mountEl.querySelector('#rab-detail-kegiatan-switcher')?.addEventListener('change', (e) => {
    if (typeof onSelectKegiatan === 'function') onSelectKegiatan(e.target.value);
  });

  mountEl.querySelector('#btn-detail-add-rab')?.addEventListener('click', () => {
    if (store.isDppkRabLocked()) {
      showToast(store.getInputDeadlineStatus().label, 'error');
      return;
    }
    openRabModal(null, keg.id, triggerRefresh);
  });

  mountEl.querySelectorAll('[data-edit-rab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const rabId = btn.getAttribute('data-edit-rab');
      const item = store.state.rabItems.find(r => r.id === rabId);
      if (item) openRabModal(item, item.kegiatanId, triggerRefresh);
    });
  });

  mountEl.querySelectorAll('[data-del-rab-group]').forEach(btn => {
    btn.addEventListener('click', () => {
      const rabId = btn.getAttribute('data-del-rab-group');
      const groupDatesRaw = btn.getAttribute('data-group-dates') || '';
      const groupTanggalLabel = btn.getAttribute('data-group-tanggal-label') || '';
      const groupDatesList = groupDatesRaw.split(',').map(s => s.trim()).filter(Boolean);

      const item = store.state.rabItems.find(r => r.id === rabId);
      if (!item) return;
      const computed = store.computeRabItem(item);
      const remainingActiveCount = computed.activeAllocations.filter(a => !groupDatesList.includes(a.date)).length;

      if (remainingActiveCount === 0) {
        openConfirmModal({
          title: 'Hapus Item Belanja RAB?',
          messageHtml: 'Apakah Anda yakin ingin menghapus item belanja ini dari Rencana Anggaran Belanja?',
          targetName: escapeHtml(item.itemBelanja),
          subDetail: `${escapeHtml(computed.kegiatanNama)} • Total ${formatRupiah(computed.totalSetahun)}`,
          warningText: 'Item belanja ini akan dihapus dari seluruh jadwal pelaksanaan kegiatan terkait.',
          confirmText: 'Ya, Hapus Item RAB',
          onConfirm: () => {
            store.deleteRabItem(rabId);
            showToast('Item RAB berhasil dihapus!', 'info');
            triggerRefresh();
          }
        });
      } else {
        openConfirmModal({
          title: 'Hapus Kelompok Tanggal RAB?',
          messageHtml: `Hapus kelompok jadwal <strong>${escapeHtml(groupTanggalLabel)}</strong> dari item belanja ini?`,
          targetName: escapeHtml(item.itemBelanja),
          subDetail: `${escapeHtml(computed.kegiatanNama)} • Jadwal lain pada item ini tetap dipertahankan`,
          confirmText: 'Ya, Hapus Jadwal Ini',
          onConfirm: () => {
            for (const dIso of groupDatesList) {
              store.updateRabItemDateAllocation(rabId, dIso, { enabled: false });
            }
            showToast(`Kelompok jadwal (${groupTanggalLabel}) berhasil dihapus!`, 'info');
            triggerRefresh();
          }
        });
      }
    });
  });

  mountEl.querySelectorAll('[data-del-rab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const rabId = btn.getAttribute('data-del-rab');
      const item = store.state.rabItems.find(r => r.id === rabId);
      if (!item) return;
      const computed = store.computeRabItem(item);
      openConfirmModal({
        title: 'Hapus Item Belanja RAB?',
        messageHtml: 'Apakah Anda yakin ingin menghapus item belanja ini dari seluruh waktu pelaksanaan kegiatan ini?',
        targetName: escapeHtml(item.itemBelanja),
        subDetail: `${escapeHtml(computed.kegiatanNama)} • Total Setahun ${formatRupiah(computed.totalSetahun)}`,
        confirmText: 'Ya, Hapus Item RAB',
        onConfirm: () => {
          store.deleteRabItem(rabId);
          showToast('Item belanja dihapus!', 'info');
          triggerRefresh();
        }
      });
    });
  });

  mountEl.querySelectorAll('[data-uncheck-date-rab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const rabId = btn.getAttribute('data-uncheck-date-rab');
      const dateIso = btn.getAttribute('data-date-iso');
      const item = store.state.rabItems.find(r => r.id === rabId);
      if (!item) return;
      const computed = store.computeRabItem(item);
      if (computed.activeAllocations.length <= 1) {
        openConfirmModal({
          title: 'Hapus Item Belanja RAB?',
          messageHtml: `Tanggal ${formatDateIndo(dateIso, false)} adalah satu-satunya jadwal aktif pada item ini. Hapus item belanja dari RAB?`,
          targetName: escapeHtml(item.itemBelanja),
          subDetail: `${escapeHtml(computed.kegiatanNama)} • ${formatRupiah(computed.totalSetahun)}`,
          confirmText: 'Ya, Hapus Item',
          onConfirm: () => {
            store.deleteRabItem(rabId);
            showToast('Item belanja dihapus!', 'info');
            triggerRefresh();
          }
        });
      } else {
        store.updateRabItemDateAllocation(rabId, dateIso, { enabled: false });
        showToast(`Item dihapus dari tanggal ${formatDateIndo(dateIso, false)}`, 'info');
        triggerRefresh();
      }
    });
  });
}

export { openRabModal };

/**
 * ============================================================================
 * MODAL FORM INPUT ITEM BELANJA RAB + POPUP KATALOG PAGINATION
 * Susunan rapi urut dari atas ke bawah dengan Tabel Tanggal Pelaksanaan terstruktur:
 * 1. Pilih Kegiatan
 * 2. Pilih Item Katalog (Tombol/Input membuka Popup Tabel Katalog Ber-Pagination)
 * 3. Harga Satuan & Satuan (dalam 2 kolom sejajar seperti Gambar 1)
 * 4. Tabel Tanggal Pelaksanaan (Kolom: Centang | No | Tanggal Pelaksanaan | Kuantitas | Satuan | Subtotal)
 * 5. Total Setahun
 * ============================================================================
 */
function openRabModal(existingItem = null, defaultKegiatanId = '', onSaved) {
  const kegiatans = store.state.kegiatans;
  if (kegiatans.length === 0) {
    showToast('Tambahkan Kegiatan di menu DPPK terlebih dahulu!', 'error');
    return;
  }

  const satuanQtyList = store.state.master.satuanKuantitas || ['Orang', 'Majelis', 'Paket', 'Set', 'Unit', 'Pcs'];

  let currentKegId = existingItem ? existingItem.kegiatanId : (defaultKegiatanId || kegiatans[0].id);
  let currentKeg = kegiatans.find(k => k.id === currentKegId) || kegiatans[0];

  // Cari metadata item dari Katalog (termasuk batas Maks. Kewajaran)
  const allKatalog = store.getKatalogList();
  let matchedKatalogItem = existingItem
    ? allKatalog.find(k => String(k.nama || '').trim().toLowerCase() === String(existingItem.itemBelanja || '').trim().toLowerCase())
    : null;
  let currentMaksBiaya = matchedKatalogItem && Number(matchedKatalogItem.maksBiaya) > 0
    ? Number(matchedKatalogItem.maksBiaya)
    : 0;

  let allocations = store.normalizeDateAllocations(
    existingItem || { kuantitasJml: 1, selectedDates: currentKeg.tanggalList },
    currentKeg
  );

  openModal({
    title: existingItem ? 'Edit Rincian Belanja (RAB)' : 'Tambah Rincian Belanja (RAB)',
    subtitle: 'Pilih item dari katalog, lalu atur kuantitas pada tabel tanggal pelaksanaan di bawah',
    size: 'lg',
    contentHtml: `
      <div class="form-grid" style="gap:16px;">
        <!-- 1. PILIH KEGIATAN -->
        <div class="form-group col-12">
          <label class="form-label">1. Pilih Detail Kegiatan *</label>
          <select id="rab-kegiatan-id" class="form-control">
            ${kegiatans.map(k => `
              <option value="${k.id}" ${k.id === currentKeg.id ? 'selected' : ''}>
                ${escapeHtml(k.nama)} — (${(k.tanggalList || []).length} Tanggal Pelaksanaan)
              </option>
            `).join('')}
          </select>
        </div>

        <!-- 2. KATALOG / NAMA ITEM BELANJA (CHOICE - READONLY, HARUS PILIH DARI KATALOG) -->
        <div class="form-group col-12">
          <label class="form-label">2. Katalog / Item Belanja (Wajib Pilih dari Katalog) *</label>
          <div style="display:flex; gap:8px; align-items:stretch;">
            <input
              type="text"
              id="rab-item-belanja"
              class="form-control font-bold"
              value="${escapeHtml(existingItem ? existingItem.itemBelanja : '')}"
              placeholder="Klik di sini atau tombol 'Pilih dari Katalog'..."
              readonly
              style="background:var(--slate-50); cursor:pointer; color:var(--slate-900);"
              title="Klik untuk memilih item dari Katalog"
            />
            <button type="button" class="btn btn-indigo" id="btn-open-katalog-popup" style="flex-shrink:0; padding:0 16px;">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <span>Pilih dari Katalog (${allKatalog.length.toLocaleString('id-ID')})</span>
            </button>
          </div>
          <span class="form-hint" id="rab-katalog-maks-hint">
            ${matchedKatalogItem
              ? `Dipilih dari Katalog: <strong>${escapeHtml(matchedKatalogItem.nama)}</strong> &bull; Biaya Default: <strong>${formatRupiah(matchedKatalogItem.hargaDefault)}</strong> &bull; Maks. Kewajaran: <strong style="color:var(--rose-600);">${formatRupiah(currentMaksBiaya)}</strong>`
              : `Klik <strong>Pilih dari Katalog</strong> untuk mencari &amp; mencentang item dari sheet <code>KATALOG</code>.`
            }
          </span>
        </div>

        <!-- 3. HARGA SATUAN (MAKS KEWAJARAN), SATUAN (LOCKED), & JENIS BELANJA (LOCKED) -->
        <div class="form-group col-4">
          <label class="form-label">3. Harga Satuan (Rp) *</label>
          <input
            type="number"
            id="rab-harga-satuan"
            class="form-control font-mono font-bold"
            min="0"
            ${currentMaksBiaya > 0 ? `max="${currentMaksBiaya}"` : ''}
            step="500"
            value="${existingItem ? existingItem.hargaSatuan : 0}"
          />
          <span class="form-hint" id="rab-harga-limit-hint">
            ${currentMaksBiaya > 0
              ? `Maks. Kewajaran: <strong>${formatRupiah(currentMaksBiaya)}</strong>`
              : 'Pilih item katalog terlebih dahulu'
            }
          </span>
        </div>

        <div class="form-group col-4">
          <label class="form-label">Satuan (Sesuai Katalog)</label>
          <input
            type="text"
            id="rab-qty-ket"
            class="form-control font-bold"
            value="${escapeHtml(existingItem ? existingItem.kuantitasKet : (matchedKatalogItem?.satuanDefault || '-'))}"
            readonly
            style="background:var(--slate-100); color:var(--slate-600); cursor:not-allowed;"
            title="Satuan otomatis mengikuti pilihan Katalog"
          />
        </div>

        <div class="form-group col-4">
          <label class="form-label">Jenis Belanja (Sesuai Katalog)</label>
          <input
            type="text"
            id="rab-jenis-belanja"
            class="form-control font-bold"
            value="${escapeHtml(existingItem ? (existingItem.jenisBelanja === 'Jasa' || existingItem.jenisBelanja === 'Jasa / Honor' ? 'Jasa' : 'Barang') : (matchedKatalogItem?.jenis || 'Barang'))}"
            readonly
            style="background:var(--slate-100); color:var(--slate-600); cursor:not-allowed;"
            title="Jenis Belanja otomatis mengikuti pilihan Katalog"
          />
        </div>

        <!-- 4. TABEL TANGGAL PELAKSANAAN & KUANTITAS PER TANGGAL -->
        <div class="form-group col-12">
          <div style="border:1px solid var(--slate-200); border-radius:10px; overflow:hidden; background:#ffffff;">
            <!-- Header Bar Tabel Tanggal Pelaksanaan -->
            <div style="padding:10px 14px; background:var(--slate-100); border-bottom:1px solid var(--slate-200); display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px;">
              <div style="font-weight:700; font-size:13px; color:var(--slate-800);" id="rab-tanggal-header-label">
                4. Tanggal Pelaksanaan (${allocations.length})
              </div>

              <!-- Isi Cepat Kuantitas Sama ke Semua Tanggal -->
              <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
                <span class="text-xs font-bold" style="color:var(--slate-600);">Samakan Kuantitas:</span>
                <input
                  type="number"
                  id="rab-bulk-qty-input"
                  class="form-control form-control-sm font-mono"
                  style="width:90px; padding:4px 8px;"
                  min="0"
                  value="${allocations[0]?.qty || 1}"
                  title="Ketik angka untuk mengisi semua tanggal sekaligus"
                />
                <button type="button" class="btn btn-indigo btn-xs" id="btn-apply-bulk-qty">
                  Terapkan Semua
                </button>
              </div>
            </div>

            <!-- Tabel Rincian Tanggal Pelaksanaan -->
            <div class="table-responsive" style="max-height:290px; overflow-y:auto;">
              <table class="data-table" style="margin:0;">
                <thead style="position:sticky; top:0; z-index:4;">
                  <tr>
                    <th style="width:44px;" class="text-center">
                      <input
                        type="checkbox"
                        id="rab-toggle-all-checkbox"
                        checked
                        title="Centang / Hapus Centang Semua Tanggal"
                        style="width:16px; height:16px; accent-color:var(--primary-600); cursor:pointer;"
                      />
                    </th>
                    <th style="width:46px;" class="text-center">NO</th>
                    <th>TANGGAL PELAKSANAAN</th>
                    <th style="width:155px;" class="text-center">KUANTITAS</th>
                    <th style="width:95px;" class="text-center">SATUAN</th>
                    <th style="width:165px;" class="text-right">SUBTOTAL (RP)</th>
                  </tr>
                </thead>
                <tbody id="rab-per-date-allocations-tbody"></tbody>
              </table>
            </div>
          </div>
        </div>

        <!-- 5. TOTAL SETAHUN -->
        <div class="col-12">
          <div class="calc-preview-banner">
            <div>
              <div class="text-xs text-muted">Ringkasan Volume &amp; Frekuensi Setahun</div>
              <div style="font-size:14px; font-weight:700; color:var(--slate-800); margin-top:2px;" id="rab-modal-qty-setahun">
                0 Orang (0 Waktu Pelaksanaan)
              </div>
            </div>
            <div style="text-align:right;">
              <div class="text-xs text-muted" style="font-weight:700; text-transform:uppercase;">Total Setahun</div>
              <div class="font-mono font-bold" style="font-size:21px; color:var(--primary-700);" id="rab-modal-total-setahun">
                Rp 0
              </div>
            </div>
          </div>
        </div>
      </div>
    `,
    onMount: (overlay) => {
      const kegSelect = overlay.querySelector('#rab-kegiatan-id');
      const itemInput = overlay.querySelector('#rab-item-belanja');
      const btnOpenKatalog = overlay.querySelector('#btn-open-katalog-popup');
      const katalogMaksHint = overlay.querySelector('#rab-katalog-maks-hint');
      const hargaInput = overlay.querySelector('#rab-harga-satuan');
      const qtyKetInput = overlay.querySelector('#rab-qty-ket');
      const jenisSelect = overlay.querySelector('#rab-jenis-belanja');
      const bulkQtyInput = overlay.querySelector('#rab-bulk-qty-input');
      const btnApplyBulk = overlay.querySelector('#btn-apply-bulk-qty');
      const toggleAllCb = overlay.querySelector('#rab-toggle-all-checkbox');
      const headerLabel = overlay.querySelector('#rab-tanggal-header-label');
      const tbodyContainer = overlay.querySelector('#rab-per-date-allocations-tbody');
      const qtySetahunEl = overlay.querySelector('#rab-modal-qty-setahun');
      const totalSetahunEl = overlay.querySelector('#rab-modal-total-setahun');

      const hargaLimitHint = overlay.querySelector('#rab-harga-limit-hint');

      function openKatalogChooser() {
        openKatalogPickerModal({
          currentValue: itemInput.value,
          onSelect: (chosen) => {
            matchedKatalogItem = chosen;
            currentMaksBiaya = Number(chosen.maksBiaya) || Number(chosen.hargaDefault) || 0;
            itemInput.value = chosen.nama;
            hargaInput.value = chosen.hargaDefault || 0;
            if (currentMaksBiaya > 0) {
              hargaInput.max = String(currentMaksBiaya);
            } else {
              hargaInput.removeAttribute('max');
            }
            qtyKetInput.value = chosen.satuanDefault || 'Unit';
            jenisSelect.value = chosen.jenis === 'Jasa' ? 'Jasa' : 'Barang';

            if (katalogMaksHint) {
              katalogMaksHint.innerHTML = `Dipilih dari Katalog: <strong>${escapeHtml(chosen.nama)}</strong> &bull; Biaya Default: <strong>${formatRupiah(chosen.hargaDefault)}</strong> &bull; Maks. Kewajaran: <strong style="color:var(--rose-600);">${formatRupiah(currentMaksBiaya)}</strong>`;
            }
            if (hargaLimitHint) {
              hargaLimitHint.innerHTML = currentMaksBiaya > 0
                ? `Maks. Kewajaran: <strong>${formatRupiah(currentMaksBiaya)}</strong>`
                : '';
            }
            renderAllocationsTable();
          }
        });
      }

      // Buka Popup Katalog saat tombol atau input Katalog diklik
      btnOpenKatalog.addEventListener('click', openKatalogChooser);
      itemInput.addEventListener('click', openKatalogChooser);

      function updateSummaryAndRowTotals() {
        const harga = Number(hargaInput.value) || 0;
        const satuan = qtyKetInput.value.trim() || 'Orang';
        let totalQty = 0;
        let activeCount = 0;
        const qtyGroupCounts = new Map();

        allocations.forEach((alloc, idx) => {
          const rowSubtotalEl = tbodyContainer.querySelector(`[data-row-subtotal="${idx}"]`);
          const rowSatuanEl = tbodyContainer.querySelector(`[data-row-satuan="${idx}"]`);
          const rowQty = alloc.enabled ? (Number(alloc.qty) || 0) : 0;
          const rowTotal = rowQty * harga;

          if (alloc.enabled && rowQty > 0) {
            totalQty += rowQty;
            activeCount++;
            qtyGroupCounts.set(rowQty, (qtyGroupCounts.get(rowQty) || 0) + 1);
          }
          if (rowSatuanEl) {
            rowSatuanEl.textContent = satuan;
          }
          if (rowSubtotalEl) {
            rowSubtotalEl.textContent = formatRupiah(rowTotal);
            rowSubtotalEl.style.color = alloc.enabled && rowQty > 0 ? 'var(--primary-700)' : 'var(--slate-400)';
          }
        });

        if (toggleAllCb) {
          toggleAllCb.checked = allocations.length > 0 && allocations.every(a => a.enabled);
        }

        headerLabel.textContent = `4. Tanggal Pelaksanaan (${activeCount} dari ${allocations.length} Tanggal Dicentang)`;
        if (qtyGroupCounts.size > 1) {
          const groupBreakdown = [...qtyGroupCounts.entries()]
            .map(([q, c]) => `${c} tgl × ${formatNumber(q)} ${satuan}`)
            .join(' + ');
          qtySetahunEl.textContent = `Total Volume: ${formatNumber(totalQty)} ${satuan} (${groupBreakdown} → Otomatis ${qtyGroupCounts.size} baris di Sheet RAB)`;
        } else {
          qtySetahunEl.textContent = `Total Volume: ${formatNumber(totalQty)} ${satuan} (${activeCount} Kali Pelaksanaan × Harga ${formatRupiah(harga)})`;
        }
        totalSetahunEl.textContent = formatRupiah(totalQty * harga);
      }

      function renderAllocationsTable() {
        const harga = Number(hargaInput.value) || 0;
        const satuan = qtyKetInput.value.trim() || 'Orang';

        if (allocations.length === 0) {
          tbodyContainer.innerHTML = `
            <tr>
              <td colspan="6" class="text-center" style="padding:22px; color:var(--text-muted);">
                Kegiatan ini belum memiliki tanggal pelaksanaan di DPPK.
              </td>
            </tr>
          `;
          updateSummaryAndRowTotals();
          return;
        }

        tbodyContainer.innerHTML = allocations.map((alloc, idx) => {
          const rowQty = alloc.enabled ? (Number(alloc.qty) || 0) : 0;
          const rowTotal = rowQty * harga;
          return `
            <tr style="${alloc.enabled ? 'background:#ffffff;' : 'background:var(--slate-50); opacity:0.65;'}">
              <td class="text-center" style="vertical-align:middle;">
                <input
                  type="checkbox"
                  data-alloc-check="${idx}"
                  ${alloc.enabled ? 'checked' : ''}
                  style="width:16px; height:16px; accent-color:var(--primary-600); cursor:pointer;"
                />
              </td>
              <td class="text-center font-mono text-xs text-muted" style="vertical-align:middle;">
                ${idx + 1}
              </td>
              <td style="vertical-align:middle;">
                <label style="cursor:pointer; font-weight:600; color:var(--slate-800); display:block;">
                  ${formatDateIndo(alloc.date, false)}
                </label>
              </td>
              <td class="text-center" style="vertical-align:middle;">
                <input
                  type="number"
                  class="form-control form-control-sm font-mono font-bold text-center"
                  data-alloc-qty="${idx}"
                  min="0"
                  step="1"
                  value="${alloc.qty}"
                  ${alloc.enabled ? '' : 'disabled'}
                  style="max-width:120px; margin:0 auto;"
                />
              </td>
              <td class="text-center text-xs" data-row-satuan="${idx}" style="vertical-align:middle; color:var(--slate-600);">
                ${escapeHtml(satuan)}
              </td>
              <td class="text-right font-mono font-bold" data-row-subtotal="${idx}" style="vertical-align:middle; color:${alloc.enabled && rowQty > 0 ? 'var(--primary-700)' : 'var(--slate-400)'};">
                ${formatRupiah(rowTotal)}
              </td>
            </tr>
          `;
        }).join('');

        tbodyContainer.querySelectorAll('[data-alloc-check]').forEach(cb => {
          cb.addEventListener('change', () => {
            const idx = parseInt(cb.getAttribute('data-alloc-check'), 10);
            allocations[idx].enabled = cb.checked;
            if (cb.checked && (!allocations[idx].qty || allocations[idx].qty <= 0)) {
              allocations[idx].qty = Number(bulkQtyInput.value) || 1;
            }
            renderAllocationsTable();
          });
        });

        tbodyContainer.querySelectorAll('[data-alloc-qty]').forEach(inp => {
          inp.addEventListener('input', () => {
            const idx = parseInt(inp.getAttribute('data-alloc-qty'), 10);
            allocations[idx].qty = Number(inp.value) || 0;
            updateSummaryAndRowTotals();
          });
        });

        updateSummaryAndRowTotals();
      }

      kegSelect.addEventListener('change', () => {
        currentKegId = kegSelect.value;
        currentKeg = kegiatans.find(k => k.id === currentKegId) || kegiatans[0];
        const defaultQty = Number(bulkQtyInput.value) || 1;
        allocations = (currentKeg.tanggalList || []).map(d => ({
          date: d,
          enabled: true,
          qty: defaultQty
        }));
        renderAllocationsTable();
      });

      btnApplyBulk.addEventListener('click', () => {
        const val = Number(bulkQtyInput.value) || 0;
        allocations.forEach(a => {
          if (a.enabled) a.qty = val;
        });
        renderAllocationsTable();
      });

      bulkQtyInput.addEventListener('input', () => {
        const val = Number(bulkQtyInput.value) || 0;
        allocations.forEach(a => {
          if (a.enabled) a.qty = val;
        });
        renderAllocationsTable();
      });

      toggleAllCb.addEventListener('change', () => {
        const isChecked = toggleAllCb.checked;
        const defaultQty = Number(bulkQtyInput.value) || 1;
        allocations.forEach(a => {
          a.enabled = isChecked;
          if (isChecked && (!a.qty || a.qty <= 0)) a.qty = defaultQty;
        });
        renderAllocationsTable();
      });

      hargaInput.addEventListener('input', () => {
        const val = Number(hargaInput.value) || 0;
        if (currentMaksBiaya > 0 && val > currentMaksBiaya) {
          hargaInput.value = currentMaksBiaya;
          showToast(`Harga Satuan dibatasi maksimal sesuai Maks. Kewajaran (${formatRupiah(currentMaksBiaya)})!`, 'error', 3000);
        }
        updateSummaryAndRowTotals();
      });
      qtyKetInput.addEventListener('input', updateSummaryAndRowTotals);

      renderAllocationsTable();
    },
    onConfirm: (overlay) => {
      const kegiatanId = overlay.querySelector('#rab-kegiatan-id').value;
      const itemBelanja = overlay.querySelector('#rab-item-belanja').value.trim();
      const hargaSatuan = Number(overlay.querySelector('#rab-harga-satuan').value) || 0;
      const kuantitasKet = overlay.querySelector('#rab-qty-ket').value.trim() || 'Unit';
      const jenisBelanja = overlay.querySelector('#rab-jenis-belanja').value.trim() || 'Barang';

      if (!itemBelanja) {
        showToast('Pilih Item Belanja dari Katalog terlebih dahulu!', 'error');
        return false;
      }

      if (currentMaksBiaya > 0 && hargaSatuan > currentMaksBiaya) {
        showToast(`Harga Satuan (${formatRupiah(hargaSatuan)}) melebihi Maks. Kewajaran (${formatRupiah(currentMaksBiaya)})!`, 'error');
        return false;
      }

      const activeAllocations = allocations.filter(a => a.enabled && Number(a.qty) > 0);
      if (activeAllocations.length === 0) {
        showToast('Centang minimal 1 Tanggal Pelaksanaan dengan Kuantitas > 0!', 'error');
        return false;
      }

      if (existingItem) {
        store.updateRabItem(existingItem.id, {
          kegiatanId,
          itemBelanja,
          jenisBelanja,
          kuantitasKet,
          hargaSatuan,
          dateAllocations: allocations
        });
        showToast('Rincian belanja berhasil diperbarui!', 'success');
      } else {
        store.addRabItem({
          kegiatanId,
          itemBelanja,
          jenisBelanja,
          kuantitasKet,
          hargaSatuan,
          dateAllocations: allocations
        });
        showToast('Rincian belanja berhasil ditambahkan!', 'success');
      }

      if (onSaved) onSaved();
      return true;
    }
  });
}

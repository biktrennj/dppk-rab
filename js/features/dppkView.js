/**
 * Fitur 2: Modul DPPK (Dokumen Perencanaan Program dan Kegiatan)
 * Mengimplementasikan alur kerja sesuai spesifikasi:
 * 1. Pilih Satuan Kerja
 * 2. Pilih Sub Satuan Kerja (dependent dropdown berdasarkan Satuan Kerja)
 * 3. Add / Edit Program (No/Kode Program & Nama Program)
 * 4. Add / Edit Kegiatan (turunan dari Program, 1 Program -> banyak Kegiatan) + Indikator & Sasaran
 * 5. Tentukan Tanggal Pelaksanaan (Multi-Date Picker / Date Keeper, bisa >1 tanggal) -> menjadi acuan Frekuensi RAB
 * 6. Anggaran otomatis bersumber dari RAB (SUMIFS)
 * 7. Dilengkapi Top Filter Bar (Cari data, Satuan Kerja, Sub Satuan Kerja, Kepengurusan Putra/Putri, Bulan, Status Anggaran)
 *    dan 3 Kartu Shape KPI (Total Program, Total Kegiatan, Total Anggaran).
 */

import { store } from '../state/store.js?v=202732';
import { formatRupiah, formatNumber, formatDateIndo, escapeHtml } from '../utils/formatters.js?v=202732';
import { openModal, openConfirmModal } from '../components/modal.js?v=202732';
import { createMultiDatePickerWidget } from '../components/datePicker.js?v=202732';
import { showToast } from '../components/toast.js?v=202732';
import { downloadCsvFile } from '../services/googleSheetsService.js?v=202732';
import { renderDppkKegiatanDetailSection, openKegiatanDetailModal } from './rabView.js?v=202732';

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

let filterState = store.getUiState('dppkFilterState', {
  mode: 'default',  // 'default' (1. Tabel DPPK Lengkap) | 'program' (2. Tabel Program)
  search: '',
  satker: '',
  subSatker: '',
  kepengurusan: '', // '' | 'Putra' | 'Putri'
  bulan: '',        // '' | '01'..'12'
  anggaran: ''      // '' | 'Beranggaran' | 'Non Anggaran'
});
if (filterState.mode !== 'default' && filterState.mode !== 'program') {
  filterState.mode = 'default';
}

/**
 * Mengecek apakah sebuah kegiatan cocok dengan filter yang sedang aktif
 */
function matchesKegiatanFilter(keg, prog) {
  // 1. Filter Kepengurusan (Putra / Putri)
  if (filterState.kepengurusan) {
    const kep = store.getKepengurusanBySatker(keg.satker);
    if (kep !== filterState.kepengurusan) return false;
  }

  // 2. Filter Satuan Kerja
  if (filterState.satker && keg.satker !== filterState.satker) return false;

  // 3. Filter Sub Satuan Kerja
  if (filterState.subSatker && keg.subSatker !== filterState.subSatker) return false;

  // 4. Filter Bulan Pelaksanaan (berdasarkan tanggalList YYYY-MM-DD)
  if (filterState.bulan) {
    const dates = Array.isArray(keg.tanggalList) ? keg.tanggalList : [];
    const hasMonth = dates.some(d => {
      const parts = String(d).split('-');
      return parts.length >= 2 && parts[1] === filterState.bulan;
    });
    if (!hasMonth) return false;
  }

  // 5. Filter Status Anggaran (Beranggaran / Non Anggaran)
  const anggaranKeg = store.getAnggaranKegiatan(keg.id);
  if (filterState.anggaran === 'Beranggaran' && anggaranKeg <= 0) return false;
  if (filterState.anggaran === 'Non Anggaran' && anggaranKeg > 0) return false;

  // 6. Filter Pencarian Teks
  const q = filterState.search.trim().toLowerCase();
  if (q) {
    const progName = prog ? prog.nama.toLowerCase() : '';
    const matchText =
      (keg.nama || '').toLowerCase().includes(q) ||
      (keg.kode || '').toLowerCase().includes(q) ||
      (keg.indikator || '').toLowerCase().includes(q) ||
      (keg.sasaran || '').toLowerCase().includes(q) ||
      (keg.satker || '').toLowerCase().includes(q) ||
      (keg.subSatker || '').toLowerCase().includes(q) ||
      progName.includes(q);
    if (!matchText) return false;
  }

  return true;
}

/**
 * Menghitung daftar Program & Kegiatan yang lolos filter beserta metrik untuk 3 Shape Card
 */
function computeFilteredDppkData() {
  const hasAnyKegiatanLevelFilter = Boolean(
    filterState.satker ||
    filterState.subSatker ||
    filterState.kepengurusan ||
    filterState.bulan ||
    filterState.anggaran
  );
  const q = filterState.search.trim().toLowerCase();

  const programEntries = [];
  let totalKegiatanCount = 0;
  let totalAnggaranSum = 0;

  store.state.programs.forEach((prog) => {
    const matchedKegiatans = store.state.kegiatans.filter(k =>
      k.programId === prog.id && matchesKegiatanFilter(k, prog)
    );

    const progMatchesSearch = !q || (prog.nama || '').toLowerCase().includes(q);
    const shouldIncludeProgram =
      matchedKegiatans.length > 0 || (!hasAnyKegiatanLevelFilter && progMatchesSearch);

    if (shouldIncludeProgram) {
      const progAnggaran = matchedKegiatans.reduce((sum, k) => sum + store.getAnggaranKegiatan(k.id), 0);
      totalKegiatanCount += matchedKegiatans.length;
      totalAnggaranSum += progAnggaran;
      programEntries.push({
        prog,
        kegiatans: matchedKegiatans,
        progAnggaran
      });
    }
  });

  return {
    programEntries,
    totalProgramCount: programEntries.length,
    totalKegiatanCount,
    totalAnggaranSum
  };
}

export function renderDppkView(container, navigateToTab, options = {}) {
  if (options && (options.mode === 'default' || options.mode === 'program')) {
    filterState.mode = options.mode;
  }
  if (filterState.mode !== 'default' && filterState.mode !== 'program') {
    filterState.mode = 'default';
  }
  store.saveUiState('dppkFilterState', filterState);

  // Jika sedang membuka sub-halaman Detail Per Waktu Pelaksanaan (Per Kegiatan) di dalam menu DPPK:
  if (options && options.detailKegiatanId) {
    renderDppkKegiatanDetailSection(container, options.detailKegiatanId, {
      onBackToDppk: () => {
        if (typeof navigateToTab === 'function') {
          navigateToTab('dppk', {});
        } else {
          renderDppkView(container, navigateToTab, {});
        }
      },
      onSelectKegiatan: (newKegId) => {
        if (typeof navigateToTab === 'function') {
          navigateToTab('dppk', { detailKegiatanId: newKegId });
        } else {
          renderDppkView(container, navigateToTab, { detailKegiatanId: newKegId });
        }
      },
      onRefreshView: () => {
        renderDppkView(container, navigateToTab, options);
      }
    });
    return;
  }

  const satkerList = store.getSatkerList(filterState.kepengurusan);
  // Validasi Parent-Child Strict: Satuan Kerja (Parent) -> Sub Satuan Kerja (Child)
  if (filterState.satker && !satkerList.some(s => s.nama === filterState.satker)) {
    filterState.satker = '';
    filterState.subSatker = '';
  }
  const subSatkerOptions = filterState.satker
    ? store.getSubSatkerList(filterState.satker, filterState.kepengurusan)
    : [];
  if (!filterState.satker || (filterState.subSatker && !subSatkerOptions.includes(filterState.subSatker))) {
    filterState.subSatker = '';
  }
  store.saveUiState('dppkFilterState', filterState);

  const {
    programEntries,
    totalProgramCount,
    totalKegiatanCount,
    totalAnggaranSum
  } = computeFilteredDppkData();

  const allDisplayedKegs = programEntries.flatMap(entry => entry.kegiatans);
  const hasAnyIndikator = allDisplayedKegs.some(k => String(k.indikator || '').trim().length > 0);
  const hasAnySasaran = allDisplayedKegs.some(k => String(k.sasaran || '').trim().length > 0);
  const hasActiveFilter = Boolean(
    filterState.search.trim() ||
    filterState.satker ||
    filterState.subSatker ||
    filterState.kepengurusan ||
    filterState.bulan ||
    filterState.anggaran
  );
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
      ${store.isPrimarySuperAdmin() ? `
        <button type="button" class="btn btn-secondary btn-xs" id="btn-dppk-manage-deadline">
          Atur Batas Waktu &rarr;
        </button>
      ` : ''}
    </div>
  ` : '';

  const isProgramMode = filterState.mode === 'program';

  container.innerHTML = `
    ${deadlineBannerHtml}

    <!-- SWITCHER 2 TAMPILAN DPPK -->
    <div class="surface-card" style="margin-bottom:16px;">
      <div style="padding:13px 20px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; background:var(--slate-50);">
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span class="text-xs font-bold" style="color:var(--slate-600); text-transform:uppercase; margin-right:4px;">Pilih Tampilan DPPK:</span>

          <button
            type="button"
            class="btn btn-sm ${!isProgramMode ? 'btn-primary' : 'btn-secondary'}"
            data-switch-dppk-mode="default"
          >
            1. Tabel DPPK (${totalKegiatanCount} Kegiatan)
          </button>

          <button
            type="button"
            class="btn btn-sm ${isProgramMode ? 'btn-primary' : 'btn-secondary'}"
            data-switch-dppk-mode="program"
          >
            2. Tabel Program (${totalProgramCount} Program)
          </button>
        </div>

        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-export-dppk-csv">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            <span>Unduh CSV Tampilan Ini</span>
          </button>
          <button type="button" class="btn btn-indigo btn-sm" id="btn-add-program">
            + Tambah Program
          </button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-add-kegiatan">
            + Tambah Kegiatan Baru
          </button>
        </div>
      </div>
    </div>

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
            id="dppk-filter-search"
            class="form-control"
            placeholder="Cari data..."
            value="${escapeHtml(filterState.search)}"
          />
        </div>

        <!-- 2. Semua Satuan Kerja -->
        <div class="filter-input-wrap">
          <span class="filter-input-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="2" width="16" height="20" rx="2" ry="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01"/><path d="M16 6h.01"/><path d="M12 6h.01"/><path d="M12 10h.01"/><path d="M12 14h.01"/><path d="M16 10h.01"/><path d="M16 14h.01"/><path d="M8 10h.01"/><path d="M8 14h.01"/></svg>
          </span>
          <select id="dppk-filter-satker" class="form-control">
            <option value="">Semua Satuan Kerja</option>
            ${satkerList.map(s => `<option value="${escapeHtml(s.nama)}" ${filterState.satker === s.nama ? 'selected' : ''}>${escapeHtml(s.nama)}</option>`).join('')}
          </select>
        </div>

        <!-- 3. Sub Satuan Kerja (Child dari Satuan Kerja — Strict Parent-Child) -->
        <div class="filter-input-wrap">
          <span class="filter-input-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
          </span>
          <select
            id="dppk-filter-subsatker"
            class="form-control"
            ${!filterState.satker ? 'disabled title="Pilih Satuan Kerja terlebih dahulu"' : ''}
          >
            ${!filterState.satker
              ? `<option value="">Pilih Satuan Kerja dahulu...</option>`
              : `<option value="">Semua Sub Satuan Kerja (${subSatkerOptions.length})</option>
                 ${subSatkerOptions.map(sub => `<option value="${escapeHtml(sub)}" ${filterState.subSatker === sub ? 'selected' : ''}>${escapeHtml(sub)}</option>`).join('')}`
            }
          </select>
        </div>

        <!-- 4. Semua Kepengurusan (Putra / Putri) -->
        <div class="filter-input-wrap">
          <span class="filter-input-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><polyline points="16 11 18 13 22 9"/></svg>
          </span>
          <select id="dppk-filter-kepengurusan" class="form-control">
            <option value="">Semua Kepengurusan</option>
            <option value="Putra" ${filterState.kepengurusan === 'Putra' ? 'selected' : ''}>Putra</option>
            <option value="Putri" ${filterState.kepengurusan === 'Putri' ? 'selected' : ''}>Putri</option>
          </select>
        </div>

        <!-- 5. Semua Bulan -->
        <div class="filter-input-wrap">
          <span class="filter-input-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          </span>
          <select id="dppk-filter-bulan" class="form-control">
            <option value="">Semua Bulan</option>
            ${BULAN_OPTIONS.map(b => `<option value="${b.value}" ${filterState.bulan === b.value ? 'selected' : ''}>${b.label}</option>`).join('')}
          </select>
        </div>

        <!-- 6. Semua Anggaran (Beranggaran / Non Anggaran) -->
        <div class="filter-input-wrap">
          <span class="filter-input-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>
          </span>
          <select id="dppk-filter-anggaran" class="form-control">
            <option value="">Semua Anggaran</option>
            <option value="Beranggaran" ${filterState.anggaran === 'Beranggaran' ? 'selected' : ''}>Beranggaran</option>
            <option value="Non Anggaran" ${filterState.anggaran === 'Non Anggaran' ? 'selected' : ''}>Non Anggaran</option>
          </select>
        </div>

        ${hasActiveFilter ? `
          <button type="button" class="btn-filter-reset" id="dppk-filter-reset" title="Reset semua filter">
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
          <div class="shape-kpi-value" id="dppk-kpi-total-program">${formatNumber(totalProgramCount)}</div>
        </div>
        <div class="shape-kpi-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>
        </div>
      </div>

      <div class="shape-kpi-card shape-green">
        <div>
          <div class="shape-kpi-label">TOTAL KEGIATAN</div>
          <div class="shape-kpi-value" id="dppk-kpi-total-kegiatan">${formatNumber(totalKegiatanCount)}</div>
        </div>
        <div class="shape-kpi-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
        </div>
      </div>

      <div class="shape-kpi-card shape-orange">
        <div>
          <div class="shape-kpi-label">TOTAL ANGGARAN</div>
          <div class="shape-kpi-value" id="dppk-kpi-total-anggaran">${formatRupiah(totalAnggaranSum)}</div>
        </div>
        <div class="shape-kpi-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/></svg>
        </div>
      </div>
    </div>

    ${!isProgramMode ? `
      <div class="surface-card">
        <!-- HEADER TABEL 1: TABEL DPPK -->
        <div class="card-header">
          <div>
            <h3 class="card-title">1. Tabel DPPK (Dokumen Perencanaan Program dan Kegiatan)</h3>
            <p class="card-subtitle">Kolom Anggaran terhitung otomatis dari rincian RAB. Klik 2 kali pada baris Program atau Kegiatan untuk melihat detail.</p>
          </div>
        </div>

        <!-- SPREADSHEET TABLE -->
        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:48px;" class="text-center">NO</th>
                <th style="min-width:135px;">SATUAN KERJA</th>
                <th style="min-width:165px;">SUB SATUAN KERJA</th>
                <th style="min-width:200px;">PROGRAM</th>
                <th style="min-width:240px;">KEGIATAN</th>
                <th style="${hasAnyIndikator ? 'min-width:190px;' : 'width:1%; white-space:nowrap;'}" class="${hasAnyIndikator ? '' : 'text-center'}">INDIKATOR CAPAIAN</th>
                <th style="${hasAnySasaran ? 'min-width:125px;' : 'width:1%; white-space:nowrap;'}" class="${hasAnySasaran ? '' : 'text-center'}">SASARAN</th>
                <th style="min-width:210px;">WAKTU PELAKSANAAN</th>
                <th style="width:145px; white-space:nowrap;" class="text-right">ANGGARAN (RAB)</th>
                <th style="width:115px; white-space:nowrap;" class="text-center">AKSI</th>
              </tr>
            </thead>
            <tbody>
              ${renderDppkRowsHtml(programEntries, hasAnyIndikator, hasAnySasaran)}
            </tbody>
            <tfoot>
              <tr style="background:var(--slate-100); font-weight:800;">
                <td colspan="8" class="text-right">TOTAL ANGGARAN DPPK (SUM DARI RAB)</td>
                <td class="text-right font-mono" style="color:var(--primary-800); font-size:14px;">${formatRupiah(totalAnggaranSum)}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    ` : `
      <div class="surface-card">
        <!-- HEADER TABEL 2: TABEL PROGRAM -->
        <div class="card-header">
          <div>
            <h3 class="card-title">2. Tabel Program (Rekapitulasi Per Program DPPK)</h3>
            <p class="card-subtitle">Menampilkan ringkasan setiap Program beserta jumlah Sub Satuan Kerja, jumlah Kegiatan, dan total Anggaran RAB. Klik 2 kali baris Program untuk melihat daftar kegiatannya.</p>
          </div>
        </div>

        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:60px;" class="text-center">NO</th>
                <th>PROGRAM</th>
                <th style="width:220px;" class="text-center">JUMLAH SUB SATUAN KERJA</th>
                <th style="width:190px;" class="text-center">JUMLAH KEGIATAN</th>
                <th style="width:210px;" class="text-right">ANGGARAN</th>
              </tr>
            </thead>
            <tbody>
              ${renderTabelProgramRowsHtml(programEntries)}
            </tbody>
            <tfoot>
              <tr style="background:var(--slate-100); font-weight:800;">
                <td colspan="2" class="text-right">TOTAL KESELURUHAN (${formatNumber(totalProgramCount)} PROGRAM)</td>
                <td class="text-center font-mono">
                  ${formatNumber(new Set(allDisplayedKegs.map(k => k.subSatker).filter(Boolean)).size)} Sub Satuan Kerja
                </td>
                <td class="text-center font-mono">
                  ${formatNumber(totalKegiatanCount)} Kegiatan
                </td>
                <td class="text-right font-mono" style="color:var(--primary-800); font-size:14px;">
                  ${formatRupiah(totalAnggaranSum)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    `}
  `;

  // Bind switcher 2 tampilan DPPK
  container.querySelectorAll('[data-switch-dppk-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      filterState.mode = btn.getAttribute('data-switch-dppk-mode');
      renderDppkView(container, navigateToTab);
    });
  });

  // Event Listeners 6 Filter
  container.querySelector('#dppk-filter-search')?.addEventListener('input', (e) => {
    filterState.search = e.target.value;
    const pos = e.target.selectionStart;
    renderDppkView(container, navigateToTab);
    const inputAfter = container.querySelector('#dppk-filter-search');
    if (inputAfter) {
      inputAfter.focus();
      try { inputAfter.setSelectionRange(pos, pos); } catch (_) { }
    }
  });

  container.querySelector('#dppk-filter-satker')?.addEventListener('change', (e) => {
    filterState.satker = e.target.value;
    filterState.subSatker = '';
    renderDppkView(container, navigateToTab);
  });

  container.querySelector('#dppk-filter-subsatker')?.addEventListener('change', (e) => {
    filterState.subSatker = e.target.value;
    renderDppkView(container, navigateToTab);
  });

  container.querySelector('#dppk-filter-kepengurusan')?.addEventListener('change', (e) => {
    filterState.kepengurusan = e.target.value;
    if (filterState.satker && filterState.kepengurusan) {
      const satkerKep = store.getKepengurusanBySatker(filterState.satker);
      if (satkerKep !== filterState.kepengurusan) {
        filterState.satker = '';
        filterState.subSatker = '';
      }
    }
    renderDppkView(container, navigateToTab);
  });

  container.querySelector('#dppk-filter-bulan')?.addEventListener('change', (e) => {
    filterState.bulan = e.target.value;
    renderDppkView(container, navigateToTab);
  });

  container.querySelector('#dppk-filter-anggaran')?.addEventListener('change', (e) => {
    filterState.anggaran = e.target.value;
    renderDppkView(container, navigateToTab);
  });

  container.querySelector('#dppk-filter-reset')?.addEventListener('click', () => {
    filterState.search = '';
    filterState.satker = '';
    filterState.subSatker = '';
    filterState.kepengurusan = '';
    filterState.bulan = '';
    filterState.anggaran = '';
    renderDppkView(container, navigateToTab);
  });

  // Tombol Pintasan Atur Batas Waktu (khusus Administrator Biktren)
  container.querySelector('#btn-dppk-manage-deadline')?.addEventListener('click', () => {
    if (typeof navigateToTab === 'function') navigateToTab('sync');
  });

  // Tombol Tambah Program & Kegiatan
  container.querySelector('#btn-add-program')?.addEventListener('click', () => {
    if (store.isDppkRabLocked()) {
      showToast(store.getInputDeadlineStatus().label, 'error');
      return;
    }
    openProgramModal(null, () => renderDppkView(container, navigateToTab));
  });

  container.querySelector('#btn-add-kegiatan')?.addEventListener('click', () => {
    if (store.isDppkRabLocked()) {
      showToast(store.getInputDeadlineStatus().label, 'error');
      return;
    }
    openKegiatanModal(null, null, () => renderDppkView(container, navigateToTab));
  });

  // Export CSV sesuai tampilan aktif (1. Tabel DPPK atau 2. Tabel Program)
  container.querySelector('#btn-export-dppk-csv')?.addEventListener('click', () => {
    if (filterState.mode === 'program') {
      const headers = ['NO', 'PROGRAM', 'JUMLAH SUB SATUAN KERJA', 'JUMLAH KEGIATAN', 'ANGGARAN'];
      const rows = programEntries.map(({ prog, kegiatans, progAnggaran }, idx) => {
        const subCount = new Set(kegiatans.map(k => k.subSatker).filter(Boolean)).size;
        return [
          idx + 1,
          prog.nama,
          subCount,
          kegiatans.length,
          progAnggaran
        ];
      });
      downloadCsvFile('DPPK_Tabel_Program_2027.csv', headers, rows);
      showToast('File CSV Tabel Program berhasil diunduh!', 'success');
    } else {
      const { dppkExportRows } = store.buildSheetExportPayload();
      const headers = ['NO', 'SATUAN KERJA', 'SUB SATUAN KERJA', 'PROGRAM', 'KEGIATAN', 'INDIKATOR CAPAIAN', 'SASARAN', 'WAKTU PELAKSANAAN', 'ANGGARAN'];
      const rows = dppkExportRows.map(r => [
        r.no, r.satker, r.subSatker, r.program, r.kegiatan, r.indikator, r.sasaran, r.waktu, r.anggaran
      ]);
      downloadCsvFile('DPPK_Perencanaan_2027.csv', headers, rows);
      showToast('File CSV DPPK berhasil diunduh!', 'success');
    }
  });

  // Aksi di dalam Tabel
  container.querySelectorAll('[data-add-keg-for-prog]').forEach(btn => {
    btn.addEventListener('click', () => {
      const progId = btn.getAttribute('data-add-keg-for-prog');
      openKegiatanModal(null, progId, () => renderDppkView(container, navigateToTab));
    });
  });

  container.querySelectorAll('[data-edit-prog]').forEach(btn => {
    btn.addEventListener('click', () => {
      const progId = btn.getAttribute('data-edit-prog');
      const prog = store.state.programs.find(p => p.id === progId);
      if (prog) openProgramModal(prog, () => renderDppkView(container, navigateToTab));
    });
  });

  container.querySelectorAll('[data-del-prog]').forEach(btn => {
    btn.addEventListener('click', () => {
      const progId = btn.getAttribute('data-del-prog');
      const prog = store.state.programs.find(p => p.id === progId);
      if (!prog) return;
      const childKegs = store.state.kegiatans.filter(k => k.programId === prog.id);
      const totalProgBudget = store.getAnggaranProgram(prog.id);
      openConfirmModal({
        title: 'Hapus Program DPPK?',
        messageHtml: 'Apakah Anda yakin ingin menghapus Program ini beserta seluruh Kegiatan dan rincian RAB di bawahnya?',
        targetName: escapeHtml(prog.nama),
        subDetail: `${childKegs.length} Kegiatan Terkait • Total Anggaran ${formatRupiah(totalProgBudget)}`,
        warningText: childKegs.length > 0
          ? `Menghapus program ini juga akan menghapus ${childKegs.length} kegiatan beserta seluruh item RAB-nya.`
          : 'Program ini akan dihapus secara permanen dan disinkronkan ke Google Sheet.',
        confirmText: 'Ya, Hapus Program',
        onConfirm: () => {
          store.deleteProgram(progId);
          showToast('Program berhasil dihapus', 'info');
          renderDppkView(container, navigateToTab);
        }
      });
    });
  });

  container.querySelectorAll('[data-edit-keg]').forEach(btn => {
    btn.addEventListener('click', () => {
      const kegId = btn.getAttribute('data-edit-keg');
      const keg = store.state.kegiatans.find(k => k.id === kegId);
      if (keg) openKegiatanModal(keg, keg.programId, () => renderDppkView(container, navigateToTab));
    });
  });

  container.querySelectorAll('[data-del-keg]').forEach(btn => {
    btn.addEventListener('click', () => {
      const kegId = btn.getAttribute('data-del-keg');
      const keg = store.state.kegiatans.find(k => k.id === kegId);
      if (!keg) return;
      const rabItems = store.getRabItemsByKegiatan(keg.id);
      const totalKegBudget = store.getAnggaranKegiatan(keg.id);
      openConfirmModal({
        title: 'Hapus Kegiatan DPPK?',
        messageHtml: 'Apakah Anda yakin ingin menghapus Kegiatan ini beserta seluruh rincian belanja RAB-nya?',
        targetName: escapeHtml(keg.nama),
        subDetail: `${escapeHtml(keg.satker)} • ${escapeHtml(keg.subSatker)} (${rabItems.length} Item RAB • ${formatRupiah(totalKegBudget)})`,
        warningText: rabItems.length > 0
          ? `Terdapat ${rabItems.length} item belanja RAB senilai ${formatRupiah(totalKegBudget)} yang akan ikut terhapus.`
          : 'Kegiatan ini akan dihapus secara permanen dan disinkronkan ke Google Sheet.',
        confirmText: 'Ya, Hapus Kegiatan',
        onConfirm: () => {
          store.deleteKegiatan(kegId);
          showToast('Kegiatan berhasil dihapus', 'info');
          renderDppkView(container, navigateToTab);
        }
      });
    });
  });

  container.querySelectorAll('[data-open-rab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const kegId = btn.getAttribute('data-open-rab');
      navigateToTab('dppk', { detailKegiatanId: kegId });
    });
  });

  // Fitur Detail Klik 2 Kali (Double-Click) pada Baris Kegiatan & Baris Program
  container.querySelectorAll('tr[data-dblclick-keg]').forEach(row => {
    row.addEventListener('dblclick', (e) => {
      if (e.target.closest('button, a, input, select')) return;
      const kegId = row.getAttribute('data-dblclick-keg');
      if (kegId) openKegiatanDetailModal(kegId);
    });
  });

  container.querySelectorAll('tr[data-dblclick-prog]').forEach(row => {
    row.addEventListener('dblclick', (e) => {
      if (e.target.closest('button, a, input, select')) return;
      const progId = row.getAttribute('data-dblclick-prog');
      if (progId) openProgramDetailModal(progId);
    });
  });
}

function renderTabelProgramRowsHtml(programEntries) {
  if (!Array.isArray(programEntries) || programEntries.length === 0) {
    return `
      <tr>
        <td colspan="5" class="text-center" style="padding:36px; color:var(--text-muted);">
          Belum ada data Program yang sesuai filter.
        </td>
      </tr>
    `;
  }

  return programEntries.map(({ prog, kegiatans, progAnggaran }, idx) => {
    const uniqueSubSatkers = [...new Set(kegiatans.map(k => k.subSatker).filter(Boolean))];
    return `
      <tr data-dblclick-prog="${prog.id}" title="Klik 2 kali untuk melihat detail Program &amp; daftar kegiatannya">
        <td class="text-center font-mono font-bold">${idx + 1}</td>
        <td>
          <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;">
            <div class="font-bold" style="color:var(--slate-900); font-size:13.5px;">${escapeHtml(prog.nama)}</div>
            <div style="display:flex; gap:4px; align-items:center;">
              <button type="button" class="btn btn-primary btn-xs" data-add-keg-for-prog="${prog.id}" title="Tambah Kegiatan di Program ini">+ Keg</button>
              <button type="button" class="btn btn-secondary btn-xs" data-edit-prog="${prog.id}" title="Edit Program">Edit</button>
              <button type="button" class="btn btn-ghost-danger btn-xs" data-del-prog="${prog.id}" title="Hapus Program">&times;</button>
            </div>
          </div>
        </td>
        <td class="text-center">
          <span class="badge badge-indigo" style="font-size:12px; padding:4px 10px;">
            ${formatNumber(uniqueSubSatkers.length)} Sub Satuan Kerja
          </span>
        </td>
        <td class="text-center">
          <span class="badge badge-emerald" style="font-size:12px; padding:4px 10px;">
            ${formatNumber(kegiatans.length)} Kegiatan
          </span>
        </td>
        <td class="text-right font-mono font-bold" style="color:${progAnggaran > 0 ? 'var(--primary-700)' : 'var(--slate-500)'}; font-size:13.5px;">
          ${formatRupiah(progAnggaran)}
        </td>
      </tr>
    `;
  }).join('');
}

function renderDppkRowsHtml(programEntries, hasAnyIndikator = false, hasAnySasaran = false) {
  const htmlRows = [];

  programEntries.forEach(({ prog, kegiatans, progAnggaran }, idx) => {
    const uniqueSubSatkers = [...new Set(kegiatans.map(k => k.subSatker).filter(Boolean))];

    // Baris Header Program (Persis struktur Sheet DPPK Baris 2: Program berlaku lintas Satker/Sub Satker)
    htmlRows.push(`
      <tr class="program-header-row" data-dblclick-prog="${prog.id}" title="Klik 2 kali untuk melihat detail Program &amp; daftar kegiatannya">
        <td class="text-center font-mono">${idx + 1}</td>
        <td colspan="2" class="text-xs" style="color:var(--primary-800); font-weight:600;">
          ${uniqueSubSatkers.length > 0
        ? `${uniqueSubSatkers.length} Sub Satuan Kerja`
        : `<span class="text-muted">Lintas Satuan Kerja</span>`
      }
        </td>
        <td colspan="5">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;">
            <span><strong>PROGRAM:</strong> ${escapeHtml(prog.nama)}</span>
            <span class="badge badge-emerald">${kegiatans.length} Kegiatan</span>
          </div>
        </td>
        <td class="text-right font-mono">${formatRupiah(progAnggaran)}</td>
        <td class="text-center">
          <div style="display:flex; gap:4px; justify-content:center; flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-xs" data-add-keg-for-prog="${prog.id}" title="Tambah Kegiatan di Program ini">+ Keg</button>
            <button type="button" class="btn btn-secondary btn-xs" data-edit-prog="${prog.id}" title="Edit Program">Edit</button>
            <button type="button" class="btn btn-ghost-danger btn-xs" data-del-prog="${prog.id}" title="Hapus Program">&times;</button>
          </div>
        </td>
      </tr>
    `);

    // Baris Kegiatan Turunan
    kegiatans.forEach(keg => {
      const anggaranKeg = store.getAnggaranKegiatan(keg.id);
      const rabCount = store.getRabItemsByKegiatan(keg.id).length;
      const dates = keg.tanggalList || [];
      const kep = store.getKepengurusanBySatker(keg.satker);

      htmlRows.push(`
        <tr data-dblclick-keg="${keg.id}" title="Klik 2 kali untuk melihat detail Kegiatan &amp; rincian RAB">
          <td class="text-center text-muted font-mono text-xs">${escapeHtml(keg.kode)}</td>
          <td>
            <div>${escapeHtml(keg.satker)}</div>
            ${kep ? `<span class="badge ${kep === 'Putra' ? 'badge-indigo' : 'badge-emerald'}" style="margin-top:3px; font-size:10px;">${escapeHtml(kep)}</span>` : ''}
          </td>
          <td>${escapeHtml(keg.subSatker)}</td>
          <td class="text-muted text-xs">${escapeHtml(prog.nama)}</td>
          <td>
            <div class="font-bold" style="color:var(--slate-900);">${escapeHtml(keg.nama)}</div>
          </td>
          <td class="${String(keg.indikator || '').trim() ? '' : 'text-center'}">
            ${String(keg.indikator || '').trim()
          ? `<div class="multiline-cell">${escapeHtml(keg.indikator)}</div>`
          : `<span class="text-muted text-xs" title="Belum diisi">&mdash;</span>`
        }
          </td>
          <td class="${String(keg.sasaran || '').trim() ? '' : 'text-center'}">
            ${String(keg.sasaran || '').trim()
          ? escapeHtml(keg.sasaran)
          : `<span class="text-muted text-xs" title="Belum diisi">&mdash;</span>`
        }
          </td>
          <td>
            <div style="margin-bottom:4px;">
              <span class="badge badge-indigo">${dates.length} Waktu Pelaksanaan</span>
            </div>
            <div class="date-chip-list">
              ${dates.slice(0, 4).map(d => `<span class="date-chip">${formatDateIndo(d, true)}</span>`).join('')}
              ${dates.length > 4 ? `<span class="badge badge-slate" title="${dates.map(d => formatDateIndo(d, false)).join(', ')}">+${dates.length - 4} tanggal lainnya</span>` : ''}
            </div>
          </td>
          <td class="text-right">
            <div class="font-mono font-bold" style="color:${anggaranKeg > 0 ? 'var(--primary-700)' : 'var(--slate-500)'};">
              ${formatRupiah(anggaranKeg)}
            </div>
            <button type="button" class="btn btn-ghost btn-xs" data-open-rab="${keg.id}" style="margin-top:4px; color:var(--indigo-600);">
              ${rabCount} Item RAB &rarr;
            </button>
          </td>
          <td class="text-center">
            <div style="display:flex; gap:5px; justify-content:center;">
              <button type="button" class="btn btn-secondary btn-xs" data-edit-keg="${keg.id}">Edit</button>
              <button type="button" class="btn btn-ghost-danger btn-xs" data-del-keg="${keg.id}">&times;</button>
            </div>
          </td>
        </tr>
      `);
    });
  });

  if (htmlRows.length === 0) {
    return `
      <tr>
        <td colspan="10" class="text-center" style="padding:36px; color:var(--text-muted);">
          Belum ada data Program/Kegiatan yang sesuai filter. Klik <strong>+ Tambah Program</strong> atau <strong>+ Tambah Kegiatan Baru</strong>.
        </td>
      </tr>
    `;
  }

  return htmlRows.join('');
}

/**
 * Modal Tambah / Edit Program (Hanya 2 Kolom Urut Atas ke Bawah:
 * 1. No / Kode Program (Otomatis)
 * 2. Nama Program *
 * Karena Program dapat dimiliki oleh berbagai Satuan Kerja & Sub Satuan Kerja)
 */
function openProgramModal(existingProg = null, onSaved) {
  const maxProgNum = store.state.programs.reduce((max, p) => {
    const n = parseInt(p.kode, 10);
    return !isNaN(n) && n > max ? n : max;
  }, 0);
  const nextKode = existingProg ? existingProg.kode : String(maxProgNum + 1);
  const cleanExistingNama = existingProg
    ? existingProg.nama.replace(new RegExp(`^${existingProg.kode}\\.?\\s*`), '')
    : '';

  openModal({
    title: existingProg ? 'Edit Program DPPK' : 'Tambah Program Baru (DPPK)',
    subtitle: 'Program bersifat lintas Satuan Kerja (Satuan Kerja & Sub Satuan Kerja dipilih saat menambah Kegiatan)',
    size: 'sm',
    contentHtml: `
      <div class="form-grid">
        <div class="form-group col-12">
          <label class="form-label">1. No / Kode Program (Otomatis)</label>
          <input
            type="text"
            id="prog-kode"
            class="form-control font-mono font-bold"
            value="${escapeHtml(nextKode)}"
            readonly
            style="background:var(--slate-100); color:var(--slate-600); cursor:not-allowed;"
          />
          <span class="form-hint">Nomor urut program terisi otomatis.</span>
        </div>

        <div class="form-group col-12">
          <label class="form-label">2. Nama Program *</label>
          <input
            type="text"
            id="prog-nama"
            class="form-control"
            value="${escapeHtml(cleanExistingNama)}"
            placeholder="Contoh: Standardisasi & Optimalisasi Pelaksanaan Pengajian Kitab..."
            autofocus
          />
        </div>
      </div>
    `,
    onConfirm: (overlay) => {
      const kode = overlay.querySelector('#prog-kode').value.trim();
      const rawNama = overlay.querySelector('#prog-nama').value.trim();

      if (!rawNama) {
        showToast('Nama Program wajib diisi!', 'error');
        return false;
      }

      const cleanNama = rawNama.replace(new RegExp(`^${kode}\\.?\\s*`), '');
      const fullNama = `${kode}. ${cleanNama}`;

      // Validasi anti-duplikat nama Program (mengabaikan nomor urut, huruf besar/kecil, dan spasi ganda)
      const duplicateProg = store.findDuplicateProgramByName(cleanNama, existingProg ? existingProg.id : null);
      if (duplicateProg) {
        showToast(`Nama Program sudah ada (${duplicateProg.nama}). Tidak boleh input program duplikat!`, 'error', 4500);
        return false;
      }

      try {
        if (existingProg) {
          store.updateProgram(existingProg.id, { kode, nama: fullNama });
          showToast('Program berhasil diperbarui!', 'success');
        } else {
          store.addProgram({ kode, nama: fullNama });
          showToast('Program baru berhasil ditambahkan!', 'success');
        }
      } catch (err) {
        showToast(err.message || 'Gagal menyimpan Program!', 'error', 4500);
        return false;
      }

      if (onSaved) onSaved();
      return true;
    }
  });
}

/**
 * Popup Detail Program & Daftar Kegiatannya (saat klik 2 kali baris Program di menu DPPK)
 */
function openProgramDetailModal(progId) {
  const prog = store.state.programs.find(p => p.id === progId);
  if (!prog) {
    showToast('Data program tidak ditemukan.', 'error');
    return;
  }

  const allProgKegs = store.state.kegiatans.filter(k => k.programId === prog.id);
  const totalAnggaranProg = allProgKegs.reduce((sum, k) => sum + store.getAnggaranKegiatan(k.id), 0);
  const uniqueSubSatkers = [...new Set(allProgKegs.map(k => k.subSatker).filter(Boolean))];
  const hasActiveFilter = Boolean(
    filterState.search.trim() ||
    filterState.satker ||
    filterState.subSatker ||
    filterState.kepengurusan ||
    filterState.bulan ||
    filterState.anggaran
  );

  const subSatkerChipsHtml = uniqueSubSatkers.length > 0
    ? `
      <div style="margin-bottom:16px;">
        <div class="text-xs font-bold" style="color:var(--slate-600); text-transform:uppercase; letter-spacing:0.04em; margin-bottom:6px;">
          Sub Satuan Kerja Pelaksana (${uniqueSubSatkers.length})
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:6px;">
          ${uniqueSubSatkers.map(sub => `<span class="badge badge-indigo" style="font-size:11.5px; padding:4px 9px;">${escapeHtml(sub)}</span>`).join('')}
        </div>
      </div>
    `
    : '';

  const rowsHtml = allProgKegs.length === 0
    ? `
      <tr>
        <td colspan="7" class="text-center" style="padding:32px; color:var(--text-muted);">
          Belum ada kegiatan di bawah Program ini.
        </td>
      </tr>
    `
    : allProgKegs.map((keg) => {
      const anggaranKeg = store.getAnggaranKegiatan(keg.id);
      const rabCount = store.getRabItemsByKegiatan(keg.id).length;
      const dates = keg.tanggalList || [];
      const kep = store.getKepengurusanBySatker(keg.satker);
      const indikatorTrim = String(keg.indikator || '').trim();
      const sasaranTrim = String(keg.sasaran || '').trim();

      return `
        <tr data-modal-open-keg="${keg.id}" title="Klik 2 kali untuk melihat detail Kegiatan &amp; rincian RAB">
          <td class="text-center font-mono text-xs text-muted">${escapeHtml(keg.kode)}</td>
          <td>
            <div style="font-weight:600; font-size:12.5px;">${escapeHtml(keg.satker)}</div>
            <div class="text-xs text-muted" style="margin-top:2px;">${escapeHtml(keg.subSatker)}</div>
            ${kep ? `<span class="badge ${kep === 'Putra' ? 'badge-indigo' : 'badge-emerald'}" style="margin-top:3px; font-size:10px;">${escapeHtml(kep)}</span>` : ''}
          </td>
          <td>
            <div class="font-bold" style="color:var(--slate-900);">${escapeHtml(keg.nama)}</div>
            ${indikatorTrim ? `<div class="text-xs text-muted" style="margin-top:3px;"><strong>Indikator:</strong> ${escapeHtml(indikatorTrim)}</div>` : ''}
            ${sasaranTrim ? `<div class="text-xs text-muted" style="margin-top:2px;"><strong>Sasaran:</strong> ${escapeHtml(sasaranTrim)}</div>` : ''}
          </td>
          <td>
            <div style="margin-bottom:4px;">
              <span class="badge badge-indigo">${dates.length} Waktu</span>
            </div>
            <div class="date-chip-list">
              ${dates.slice(0, 3).map(d => `<span class="date-chip">${formatDateIndo(d, true)}</span>`).join('')}
              ${dates.length > 3 ? `<span class="badge badge-slate">+${dates.length - 3}</span>` : ''}
            </div>
          </td>
          <td class="text-center">
            <span class="badge ${rabCount > 0 ? 'badge-emerald' : 'badge-slate'}">${formatNumber(rabCount)} Item</span>
          </td>
          <td class="text-right font-mono font-bold" style="color:${anggaranKeg > 0 ? 'var(--primary-700)' : 'var(--slate-500)'};">
            ${formatRupiah(anggaranKeg)}
          </td>
          <td class="text-center">
            <button type="button" class="btn btn-secondary btn-xs" data-btn-view-keg-detail="${keg.id}" title="Lihat detail kegiatan &amp; RAB (read-only)">
              Detail &rarr;
            </button>
          </td>
        </tr>
      `;
    }).join('');

  openModal({
    title: escapeHtml(prog.nama),
    subtitle: 'Data DPPK &rsaquo; Detail Program &amp; Daftar Kegiatan',
    size: 'xl',
    hideConfirm: true,
    cancelText: 'Tutup',
    contentHtml: `
      ${hasActiveFilter ? `
        <div class="detail-readonly-banner">
          <span>Menampilkan seluruh ${formatNumber(allProgKegs.length)} kegiatan milik Program ini secara lengkap (termasuk di luar filter tabel aktif).</span>
        </div>
      ` : ''}

      <div class="detail-summary-grid">
        <div class="detail-summary-card">
          <div class="detail-summary-label">Total Kegiatan</div>
          <div class="detail-summary-value" style="color:#059669;">${formatNumber(allProgKegs.length)} Kegiatan</div>
        </div>
        <div class="detail-summary-card">
          <div class="detail-summary-label">Sub Satuan Kerja</div>
          <div class="detail-summary-value" style="color:#4f46e5;">${formatNumber(uniqueSubSatkers.length)} Sub Satker</div>
        </div>
        <div class="detail-summary-card">
          <div class="detail-summary-label">Total Anggaran Program</div>
          <div class="detail-summary-value font-mono" style="color:var(--primary-700);">${formatRupiah(totalAnggaranProg)}</div>
        </div>
      </div>

      ${subSatkerChipsHtml}

      <div class="surface-card">
        <div style="padding:12px 16px; border-bottom:1px solid var(--border-color); background:var(--slate-50); display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
          <span class="text-xs font-bold" style="color:var(--slate-700); text-transform:uppercase; letter-spacing:0.03em;">
            Daftar Kegiatan dalam Program Ini
          </span>
          <span class="text-xs text-muted">Klik 2 kali baris kegiatan atau tombol Detail untuk melihat rincian RAB</span>
        </div>

        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:60px;" class="text-center">KODE</th>
                <th style="min-width:175px;">SATUAN KERJA &amp; SUB SATKER</th>
                <th style="min-width:230px;">KEGIATAN</th>
                <th style="min-width:165px;">WAKTU PELAKSANAAN</th>
                <th style="width:95px;" class="text-center">ITEM RAB</th>
                <th style="width:145px;" class="text-right">ANGGARAN</th>
                <th style="width:90px;" class="text-center">DETAIL</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
            <tfoot>
              <tr style="background:var(--slate-100); font-weight:800;">
                <td colspan="5" class="text-right">TOTAL ANGGARAN PROGRAM</td>
                <td class="text-right font-mono" style="color:var(--primary-800); font-size:14px;">${formatRupiah(totalAnggaranProg)}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    `,
    onMount: (overlay) => {
      const openChildDetail = (kegId) => {
        openKegiatanDetailModal(kegId, {
          onBackToProgram: () => openProgramDetailModal(prog.id)
        });
      };

      overlay.querySelectorAll('[data-btn-view-keg-detail]').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const kegId = btn.getAttribute('data-btn-view-keg-detail');
          if (kegId) openChildDetail(kegId);
        });
      });

      overlay.querySelectorAll('tr[data-modal-open-keg]').forEach(row => {
        row.addEventListener('dblclick', (e) => {
          if (e.target.closest('button, a, input, select')) return;
          const kegId = row.getAttribute('data-modal-open-keg');
          if (kegId) openChildDetail(kegId);
        });
      });
    }
  });
}

/**
 * Modal Tambah / Edit Kegiatan beserta Multi-Date Picker (Date Keeper)
 * Susunan urut lurus dari atas ke bawah:
 * 1. Pilih Satuan Kerja *
 * 2. Pilih Sub Satuan Kerja *
 * 3. Pilih Program Induk *
 * 4. No / Kode Kegiatan (Otomatis)
 * 5. Nama Kegiatan *
 * 6. Indikator Capaian *
 * 7. Sasaran *
 * 8. Tanggal Pelaksanaan (Multi-Date Keeper) *
 */
function openKegiatanModal(existingKeg = null, defaultProgramId = null, onSaved) {
  const programs = store.state.programs;
  if (programs.length === 0) {
    showToast('Tambahkan minimal 1 Program terlebih dahulu!', 'error');
    return;
  }

  const satkerList = store.getSatkerList();
  const initialSatker = existingKeg ? existingKeg.satker : (filterState.satker || satkerList[0]?.nama || '');
  const initialSubSatkers = store.getSubSatkerList(initialSatker);
  const initialSubSatker = existingKeg ? existingKeg.subSatker : (filterState.subSatker || initialSubSatkers[0] || '');

  const activeProgId = existingKeg ? existingKeg.programId : (defaultProgramId || programs[0].id);
  const activeProg = programs.find(p => p.id === activeProgId) || programs[0];

  function getNextAutoKegiatanCode(progId) {
    if (existingKeg && existingKeg.programId === progId) {
      return existingKeg.kode;
    }
    const p = programs.find(item => item.id === progId) || activeProg;
    const siblings = store.state.kegiatans.filter(k => k.programId === p.id && (!existingKeg || k.id !== existingKeg.id));
    const maxSub = siblings.reduce((max, k) => {
      const parts = String(k.kode || '').split('.');
      const subNum = parseInt(parts[1], 10);
      return !isNaN(subNum) && subNum > max ? subNum : max;
    }, 0);
    return `${p.kode}.${Math.max(siblings.length, maxSub) + 1}`;
  }

  const suggestedKode = getNextAutoKegiatanCode(activeProg.id);
  const cleanExistingNama = existingKeg
    ? existingKeg.nama.replace(new RegExp(`^${existingKeg.kode.replace('.', '\\.')}\\.?\\s*`), '')
    : '';

  let datePickerWidget = null;

  openModal({
    title: existingKeg ? `Edit Kegiatan (${existingKeg.kode})` : 'Tambah Kegiatan Baru (Turunan Program)',
    subtitle: 'Pilih Satuan Kerja, Sub Satuan Kerja, dan Program Induk, lalu isi detail kegiatan',
    size: 'md',
    contentHtml: `
      <div class="form-grid">
        <div class="form-group col-12">
          <label class="form-label">1. Pilih Satuan Kerja *</label>
          <select id="keg-satker" class="form-control">
            ${satkerList.map(s => `<option value="${escapeHtml(s.nama)}" ${s.nama === initialSatker ? 'selected' : ''}>${escapeHtml(s.nama)}</option>`).join('')}
          </select>
        </div>

        <div class="form-group col-12">
          <label class="form-label">2. Pilih Sub Satuan Kerja *</label>
          <select id="keg-subsatker" class="form-control">
            ${initialSubSatkers.map(sub => `<option value="${escapeHtml(sub)}" ${sub === initialSubSatker ? 'selected' : ''}>${escapeHtml(sub)}</option>`).join('')}
          </select>
        </div>

        <div class="form-group col-12">
          <label class="form-label">3. Pilih Program Induk *</label>
          <select id="keg-program-id" class="form-control">
            ${programs.map(p => `
              <option value="${p.id}" ${p.id === activeProg.id ? 'selected' : ''}>
                ${escapeHtml(p.nama)}
              </option>
            `).join('')}
          </select>
        </div>

        <div class="form-group col-12">
          <label class="form-label">4. No / Kode Kegiatan (Otomatis)</label>
          <input
            type="text"
            id="keg-kode"
            class="form-control font-mono font-bold"
            value="${escapeHtml(suggestedKode)}"
            readonly
            style="background:var(--slate-100); color:var(--slate-600); cursor:not-allowed;"
          />
          <span class="form-hint">Nomor urut kegiatan otomatis mengikuti Program Induk yang dipilih.</span>
        </div>

        <div class="form-group col-12">
          <label class="form-label">5. Nama Kegiatan *</label>
          <input
            type="text"
            id="keg-nama"
            class="form-control"
            value="${escapeHtml(cleanExistingNama)}"
            placeholder="Contoh: Penyusunan seluruh Perangkat Instrumen Administrasi..."
            autofocus
          />
        </div>

        <div class="form-group col-12">
          <label class="form-label">6. Indikator Capaian *</label>
          <textarea
            id="keg-indikator"
            class="form-control"
            placeholder="1. Persentase kehadiran peserta ≥ 95%&#10;2. Dokumentasi kegiatan tersusun lengkap..."
          >${escapeHtml(existingKeg ? existingKeg.indikator : '')}</textarea>
        </div>

        <div class="form-group col-12">
          <label class="form-label">7. Sasaran *</label>
          <input
            type="text"
            id="keg-sasaran"
            class="form-control"
            value="${escapeHtml(existingKeg ? existingKeg.sasaran : '')}"
            placeholder="Contoh: Santri, Pengajar, dan Pengawal"
          />
        </div>

        <div class="form-group col-12">
          <label class="form-label">8. Tanggal Pelaksanaan (Multi-Date Keeper — Bisa pilih lebih dari 1 tanggal) *</label>
          <div id="keg-datekeeper-mount"></div>
        </div>
      </div>
    `,
    onMount: (overlay) => {
      const mountEl = overlay.querySelector('#keg-datekeeper-mount');
      const initialDates = existingKeg ? existingKeg.tanggalList : ['2027-01-10'];
      datePickerWidget = createMultiDatePickerWidget(mountEl, initialDates);

      const satkerSelect = overlay.querySelector('#keg-satker');
      const subSatkerSelect = overlay.querySelector('#keg-subsatker');
      const progSelect = overlay.querySelector('#keg-program-id');
      const kodeInput = overlay.querySelector('#keg-kode');

      satkerSelect.addEventListener('change', () => {
        const subs = store.getSubSatkerList(satkerSelect.value);
        subSatkerSelect.innerHTML = subs.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
      });

      progSelect.addEventListener('change', () => {
        const p = store.state.programs.find(item => item.id === progSelect.value);
        if (p) {
          kodeInput.value = getNextAutoKegiatanCode(p.id);
        }
      });
    },
    onConfirm: (overlay) => {
      const satker = overlay.querySelector('#keg-satker').value.trim();
      const subSatker = overlay.querySelector('#keg-subsatker').value.trim();
      const programId = overlay.querySelector('#keg-program-id').value;
      const kode = overlay.querySelector('#keg-kode').value.trim();
      const rawNama = overlay.querySelector('#keg-nama').value.trim();
      const indikator = overlay.querySelector('#keg-indikator').value.trim();
      const sasaran = overlay.querySelector('#keg-sasaran').value.trim();
      const tanggalList = datePickerWidget ? datePickerWidget.getDates() : [];
      const dateEntries = datePickerWidget && typeof datePickerWidget.getDateEntries === 'function'
        ? datePickerWidget.getDateEntries()
        : [];

      if (!rawNama) {
        showToast('Nama Kegiatan wajib diisi!', 'error');
        return false;
      }
      if (tanggalList.length === 0) {
        showToast('Pilih minimal 1 Tanggal Pelaksanaan pada Date Keeper!', 'error');
        return false;
      }

      const cleanNama = rawNama.replace(new RegExp(`^${kode.replace('.', '\\.')}\\.?\\s*`), '');
      const fullNama = `${kode}. ${cleanNama}`;

      if (existingKeg) {
        store.updateKegiatan(existingKeg.id, { programId, satker, subSatker, kode, nama: fullNama, indikator, sasaran, tanggalList, dateEntries });
        showToast('Kegiatan & jadwal pelaksanaan berhasil diperbarui!', 'success');
      } else {
        store.addKegiatan({ programId, satker, subSatker, kode, nama: fullNama, indikator, sasaran, tanggalList });
        showToast('Kegiatan baru berhasil ditambahkan ke DPPK!', 'success');
      }

      if (onSaved) onSaved();
      return true;
    }
  });
}

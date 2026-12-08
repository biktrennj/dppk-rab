/**
 * Fitur 4: Modul Kalender Kerja (Bulanan & Tahunan)
 * Menampilkan visualisasi Kalender Kerja Perencanaan Biktren persis seperti gambar referensi:
 * - Baris Filter Atas (5 Filter: Cari data..., Semua Satuan Kerja, Semua Sub Satuan Kerja, Semua Kepengurusan, Semua Anggaran)
 * - Kartu Banner Ringkasan ("JUMLAH KEGIATAN BULAN INI" / "JUMLAH KEGIATAN TAHUN INI")
 * - Kartu Kalender Utama:
 *   - Header Bulan & Tahun, Switcher [Bulanan | Tahunan], dan Navigasi Tahun (< 2027 >)
 *   - Barisan 12 Pill Bulan (Januari s/d Desember)
 *   - Grid Kalender 7 Hari (MINGGU s/d SABTU, dengan JUMAT berwarna merah, Tanggal Masehi, Tanggal Hijriyah, dan Badge "N Kegiatan")
 *   - Mode Tahunan: Grid 12 Bulan dalam 1 Tahun
 * - Kartu Daftar Kegiatan di Bawah Kalender:
 *   - Menampilkan daftar kegiatan pada bulan atau tanggal yang dipilih
 *   - Kolom: TANGGAL | PROGRAM & KEGIATAN | ANGGARAN | PIC & UNIT | WILAYAH KERJA | AKSI (Detail)
 */

import { store } from '../state/store.js?v=202731';
import {
  BULAN_INDO,
  BULAN_PENDEK,
  formatRupiah,
  formatNumber,
  formatDateIndo,
  getHijriDateParts,
  escapeHtml
} from '../utils/formatters.js?v=202731';
import { openModal } from '../components/modal.js?v=202731';

let kalenderState = store.getUiState('kalenderState', {
  userChangedPeriod: false,
  viewMode: 'bulanan', // 'bulanan' | 'tahunan'
  year: 2027,
  monthIdx: 0, // 0..11 (Januari..Desember)
  selectedDateIso: '', // '' berarti tampilkan seluruh kegiatan di bulan tersebut, jika 'YYYY-MM-DD' filter ke tanggal itu
  search: '',
  satker: '',
  subSatker: '',
  kepengurusan: '', // '' | 'Putra' | 'Putri'
  anggaran: ''      // '' | 'Beranggaran' | 'Non Anggaran'
});

function ensureInitialMonthYear() {
  if (kalenderState.userChangedPeriod) return;

  // Cari tanggal pelaksanaan pertama dari data kegiatan agar langsung membuka bulan yang memiliki kegiatan
  const allDates = store.state.kegiatans
    .flatMap(k => Array.isArray(k.tanggalList) ? k.tanggalList : [])
    .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();

  if (allDates.length > 0) {
    const currentPrefix = `${kalenderState.year}-${String(kalenderState.monthIdx + 1).padStart(2, '0')}-`;
    const hasInCurrentMonth = allDates.some(d => d.startsWith(currentPrefix));
    if (!hasInCurrentMonth) {
      const first = allDates[0];
      const [y, m] = first.split('-').map(n => parseInt(n, 10));
      if (!isNaN(y) && !isNaN(m)) {
        kalenderState.year = y;
        kalenderState.monthIdx = m - 1;
      }
    }
  }
}

/**
 * Mengecek apakah kegiatan lolos 5 filter atas pada halaman Kalender Kerja
 */
function matchesKalenderFilter(keg, prog) {
  if (kalenderState.kepengurusan) {
    const kep = store.getKepengurusanBySatker(keg.satker);
    if (kep !== kalenderState.kepengurusan) return false;
  }

  if (kalenderState.satker && keg.satker !== kalenderState.satker) return false;
  if (kalenderState.subSatker && keg.subSatker !== kalenderState.subSatker) return false;

  const anggaranKeg = store.getAnggaranKegiatan(keg.id);
  if (kalenderState.anggaran === 'Beranggaran' && anggaranKeg <= 0) return false;
  if (kalenderState.anggaran === 'Non Anggaran' && anggaranKeg > 0) return false;

  const q = kalenderState.search.trim().toLowerCase();
  if (q) {
    const progName = prog ? prog.nama.toLowerCase() : '';
    const match =
      (keg.nama || '').toLowerCase().includes(q) ||
      (keg.kode || '').toLowerCase().includes(q) ||
      (keg.satker || '').toLowerCase().includes(q) ||
      (keg.subSatker || '').toLowerCase().includes(q) ||
      (keg.sasaran || '').toLowerCase().includes(q) ||
      progName.includes(q);
    if (!match) return false;
  }

  return true;
}

/**
 * Menghitung anggaran sebuah kegiatan pada 1 tanggal pelaksanaan spesifik (YYYY-MM-DD)
 * Jika kegiatan memiliki rincian RAB pada tanggal tersebut, jumlahkan subtotal tanggal itu;
 * jika tidak ada alokasi tanggal spesifik, gunakan total anggaran kegiatan.
 */
function getAnggaranKegiatanOnDate(kegId, dateIso) {
  const items = store.getRabItemsByKegiatan(kegId);
  if (items.length === 0) return 0;

  let dateSum = 0;
  let hasDateAlloc = false;
  for (const item of items) {
    const alloc = (item.dateAllocations || []).find(a => a.date === dateIso && a.enabled && Number(a.qty) > 0);
    if (alloc) {
      hasDateAlloc = true;
      dateSum += (Number(alloc.qty) || 0) * (Number(item.hargaSatuan) || 0);
    }
  }
  return hasDateAlloc ? dateSum : store.getAnggaranKegiatan(kegId);
}

/**
 * Mengumpulkan semua jadwal kegiatan (occurrence per tanggal) yang lolos filter
 */
function buildFilteredOccurrences() {
  const progMap = new Map(store.state.programs.map(p => [p.id, p]));
  const occurrencesByDate = new Map(); // 'YYYY-MM-DD' -> Array of occurrence objects

  for (const keg of store.state.kegiatans) {
    const prog = progMap.get(keg.programId);
    if (!matchesKalenderFilter(keg, prog)) continue;

    const dates = Array.isArray(keg.tanggalList) ? keg.tanggalList : [];
    const totalAnggaranKeg = store.getAnggaranKegiatan(keg.id);
    const kep = store.getKepengurusanBySatker(keg.satker) || 'Putra';

    for (const dateIso of dates) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) continue;
      if (!occurrencesByDate.has(dateIso)) {
        occurrencesByDate.set(dateIso, []);
      }
      occurrencesByDate.get(dateIso).push({
        dateIso,
        keg,
        prog,
        kepengurusan: kep,
        anggaranOnDate: getAnggaranKegiatanOnDate(keg.id, dateIso),
        totalAnggaranKeg
      });
    }
  }

  return occurrencesByDate;
}

export function renderKalenderView(container, navigateToTab) {
  ensureInitialMonthYear();
  store.saveUiState('kalenderState', kalenderState);

  const satkerList = store.getSatkerList(kalenderState.kepengurusan);
  if (kalenderState.satker && !satkerList.some(s => s.nama === kalenderState.satker)) {
    kalenderState.satker = '';
    kalenderState.subSatker = '';
  }
  const subSatkerOptions = kalenderState.satker
    ? store.getSubSatkerList(kalenderState.satker, kalenderState.kepengurusan)
    : [];
  if (!kalenderState.satker || (kalenderState.subSatker && !subSatkerOptions.includes(kalenderState.subSatker))) {
    kalenderState.subSatker = '';
  }
  store.saveUiState('kalenderState', kalenderState);
  const occurrencesByDate = buildFilteredOccurrences();

  const yearStr = String(kalenderState.year);
  const monthStr = String(kalenderState.monthIdx + 1).padStart(2, '0');
  const monthPrefix = `${yearStr}-${monthStr}-`;
  const monthName = BULAN_INDO[kalenderState.monthIdx];

  // Hitung total kegiatan pada bulan aktif & tahun aktif
  const monthOccurrences = [];
  const yearOccurrences = [];

  for (const [dateIso, list] of occurrencesByDate.entries()) {
    if (dateIso.startsWith(`${yearStr}-`)) {
      yearOccurrences.push(...list);
    }
    if (dateIso.startsWith(monthPrefix)) {
      monthOccurrences.push(...list);
    }
  }

  monthOccurrences.sort((a, b) => a.dateIso.localeCompare(b.dateIso) || String(a.keg.kode || '').localeCompare(String(b.keg.kode || '')));
  yearOccurrences.sort((a, b) => a.dateIso.localeCompare(b.dateIso) || String(a.keg.kode || '').localeCompare(String(b.keg.kode || '')));

  const isBulanan = kalenderState.viewMode === 'bulanan';
  const bannerCount = isBulanan ? monthOccurrences.length : yearOccurrences.length;
  const bannerLabel = isBulanan ? 'JUMLAH KEGIATAN BULAN INI' : 'JUMLAH KEGIATAN TAHUN INI';
  const bannerSub = isBulanan ? `${monthName} ${yearStr}` : `Tahun Anggaran ${yearStr}`;

  // Daftar kegiatan yang ditampilkan di tabel bawah
  const displayedOccurrences = isBulanan
    ? (kalenderState.selectedDateIso
      ? (occurrencesByDate.get(kalenderState.selectedDateIso) || [])
      : monthOccurrences)
    : yearOccurrences;

  const listHeadingText = isBulanan
    ? (kalenderState.selectedDateIso
      ? `Daftar Kegiatan - ${formatDateIndo(kalenderState.selectedDateIso, false)}`
      : `Daftar Kegiatan - ${monthName} ${yearStr}`)
    : `Daftar Kegiatan - Tahun ${yearStr}`;

  const hasActiveFilter = Boolean(
    kalenderState.search.trim() ||
    kalenderState.satker ||
    kalenderState.subSatker ||
    kalenderState.kepengurusan ||
    kalenderState.anggaran ||
    kalenderState.selectedDateIso
  );

  container.innerHTML = `
    <!-- 1. BARIS FILTER ATAS (5 KOLOM PERSIS GAMBAR KALENDER KERJA) -->
    <div class="top-filter-card">
      <div class="top-filter-grid kalender-filter-grid ${hasActiveFilter ? 'has-reset-btn' : ''}">
        <!-- Cari data... -->
        <div class="filter-input-wrap">
          <span class="filter-input-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          </span>
          <input
            type="search"
            id="kal-filter-search"
            class="form-control"
            placeholder="Cari data..."
            value="${escapeHtml(kalenderState.search)}"
          />
        </div>

        <!-- Semua Satuan Kerja -->
        <div class="filter-input-wrap">
          <span class="filter-input-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="2" width="16" height="20" rx="2" ry="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01"/><path d="M16 6h.01"/><path d="M12 6h.01"/><path d="M12 10h.01"/><path d="M12 14h.01"/><path d="M16 10h.01"/><path d="M16 14h.01"/><path d="M8 10h.01"/><path d="M8 14h.01"/></svg>
          </span>
          <select id="kal-filter-satker" class="form-control">
            <option value="">Semua Satuan Kerja</option>
            ${satkerList.map(s => `<option value="${escapeHtml(s.nama)}" ${kalenderState.satker === s.nama ? 'selected' : ''}>${escapeHtml(s.nama)}</option>`).join('')}
          </select>
        </div>

        <!-- Sub Satuan Kerja (Child dari Satuan Kerja — Strict Parent-Child) -->
        <div class="filter-input-wrap">
          <span class="filter-input-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>
          </span>
          <select
            id="kal-filter-subsatker"
            class="form-control"
            ${!kalenderState.satker ? 'disabled title="Pilih Satuan Kerja terlebih dahulu"' : ''}
          >
            ${!kalenderState.satker
              ? `<option value="">Pilih Satuan Kerja dahulu...</option>`
              : `<option value="">Semua Sub Satuan Kerja (${subSatkerOptions.length})</option>
                 ${subSatkerOptions.map(sub => `<option value="${escapeHtml(sub)}" ${kalenderState.subSatker === sub ? 'selected' : ''}>${escapeHtml(sub)}</option>`).join('')}`
            }
          </select>
        </div>

        <!-- Semua Kepengurusan -->
        <div class="filter-input-wrap">
          <span class="filter-input-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><polyline points="16 11 18 13 22 9"/></svg>
          </span>
          <select id="kal-filter-kepengurusan" class="form-control">
            <option value="">Semua Kepengurusan</option>
            <option value="Putra" ${kalenderState.kepengurusan === 'Putra' ? 'selected' : ''}>Putra</option>
            <option value="Putri" ${kalenderState.kepengurusan === 'Putri' ? 'selected' : ''}>Putri</option>
          </select>
        </div>

        <!-- Semua Anggaran -->
        <div class="filter-input-wrap">
          <span class="filter-input-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>
          </span>
          <select id="kal-filter-anggaran" class="form-control">
            <option value="">Semua Anggaran</option>
            <option value="Beranggaran" ${kalenderState.anggaran === 'Beranggaran' ? 'selected' : ''}>Beranggaran</option>
            <option value="Non Anggaran" ${kalenderState.anggaran === 'Non Anggaran' ? 'selected' : ''}>Non Anggaran</option>
          </select>
        </div>

        ${hasActiveFilter ? `
          <button type="button" class="btn-filter-reset" id="kal-filter-reset" title="Reset semua filter">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
            <span>Reset</span>
          </button>
        ` : ''}
      </div>
    </div>

    <!-- 2. KARTU BANNER JUMLAH KEGIATAN BULAN INI -->
    <div class="kal-summary-card">
      <div>
        <div class="kal-summary-label">${bannerLabel}</div>
        <div class="kal-summary-value">${formatNumber(bannerCount)} Kegiatan</div>
        <div class="kal-summary-sub">${escapeHtml(bannerSub)}</div>
      </div>
      <div class="kal-summary-icon">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="m9 16 2 2 4-4"/></svg>
      </div>
    </div>

    <!-- 3. KARTU KALENDER UTAMA -->
    <div class="surface-card kal-board-card">
      <!-- Top Header Kalender -->
      <div class="kal-board-header">
        <div class="kal-board-title-wrap">
          <span class="kal-title-icon">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          </span>
          <h3 class="kal-board-title">${isBulanan ? `${monthName} ${yearStr}` : `Kalender Tahunan ${yearStr}`}</h3>

          <div class="kal-mode-pills">
            <button type="button" class="kal-mode-btn ${isBulanan ? 'active' : ''}" data-kal-mode="bulanan">Bulanan</button>
            <button type="button" class="kal-mode-btn ${!isBulanan ? 'active' : ''}" data-kal-mode="tahunan">Tahunan</button>
          </div>
        </div>

        <div class="kal-year-nav">
          <button type="button" class="kal-year-btn" id="kal-prev-year" title="Tahun Sebelumnya">&lsaquo;</button>
          <span class="kal-year-label">${yearStr}</span>
          <button type="button" class="kal-year-btn" id="kal-next-year" title="Tahun Berikutnya">&rsaquo;</button>
        </div>
      </div>

      ${isBulanan ? renderMonthlyCalendarHtml(occurrencesByDate) : renderYearlyCalendarHtml(occurrencesByDate)}
    </div>

    <!-- 4. DAFTAR KEGIATAN DI BAWAH KALENDER -->
    <div class="surface-card kal-list-card">
      <div class="kal-list-header">
        <div style="display:flex; align-items:center; gap:10px;">
          <span class="kal-list-dot"></span>
          <h3 class="kal-list-title">${escapeHtml(listHeadingText)}</h3>
          <span class="badge badge-indigo">${displayedOccurrences.length} Jadwal Kegiatan</span>
        </div>
        ${kalenderState.selectedDateIso ? `
          <button type="button" class="btn btn-secondary btn-xs" id="kal-reset-selected-date">
            Tampilkan Seluruh Tanggal ${escapeHtml(monthName)}
          </button>
        ` : ''}
      </div>

      <div class="table-responsive">
        <table class="kal-activity-table">
          <thead>
            <tr>
              <th style="width:90px;">TANGGAL</th>
              <th>PROGRAM &amp; KEGIATAN</th>
              <th style="width:165px;" class="text-right">ANGGARAN</th>
              <th style="width:260px;">PIC &amp; UNIT</th>
              <th style="width:140px;" class="text-center">WILAYAH KERJA</th>
              <th style="width:105px;" class="text-center">AKSI</th>
            </tr>
          </thead>
          <tbody>
            ${displayedOccurrences.length === 0 ? `
              <tr>
                <td colspan="6" class="text-center" style="padding:36px; color:var(--text-muted);">
                  Tidak ada jadwal kegiatan pada periode dan filter yang dipilih.
                </td>
              </tr>
            ` : displayedOccurrences.map(occ => {
    const parts = occ.dateIso.split('-');
    const dayNum = parseInt(parts[2], 10);
    const mIdx = parseInt(parts[1], 10) - 1;
    const shortM = (BULAN_PENDEK[mIdx] || '').toUpperCase();
    const isPutra = occ.kepengurusan === 'Putra';
    return `
                <tr>
                  <td>
                    <div class="kal-date-badge">
                      <span class="kal-date-badge-day">${dayNum}</span>
                      <span class="kal-date-badge-month">${shortM}</span>
                    </div>
                  </td>
                  <td>
                    <div class="kal-act-keg">${escapeHtml(occ.keg.nama)}</div>
                    <div class="kal-act-prog">${escapeHtml(occ.prog ? occ.prog.nama : '-')}</div>
                  </td>
                  <td class="text-right font-mono font-bold" style="color:var(--slate-800);">
                    ${formatRupiah(occ.anggaranOnDate)}
                  </td>
                  <td>
                    <div class="kal-act-subsatker">${escapeHtml(occ.keg.subSatker || '-')}</div>
                    <div class="kal-act-satker">${escapeHtml(occ.keg.satker || '-')}</div>
                  </td>
                  <td class="text-center">
                    <span class="kal-wilayah-pill ${isPutra ? 'is-putra' : 'is-putri'}">
                      ${escapeHtml(occ.kepengurusan)}
                    </span>
                  </td>
                  <td class="text-center">
                    <button
                      type="button"
                      class="kal-detail-btn"
                      data-kal-detail-keg="${occ.keg.id}"
                      data-kal-detail-date="${occ.dateIso}"
                    >
                      Detail
                    </button>
                  </td>
                </tr>
              `;
  }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  bindKalenderEvents(container, navigateToTab);
}

/**
 * Render Grid Kalender Bulanan (12 Pill Bulan + 7 Kolom Hari MINGGU..SABTU + Tanggal Hijriyah)
 */
function renderMonthlyCalendarHtml(occurrencesByDate) {
  const year = kalenderState.year;
  const monthIdx = kalenderState.monthIdx;

  const firstDayOfWeek = new Date(year, monthIdx, 1).getDay(); // 0 (Minggu) .. 6 (Sabtu)
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const totalSlots = Math.ceil((firstDayOfWeek + daysInMonth) / 7) * 7;

  const cellsHtml = [];
  for (let slot = 0; slot < totalSlots; slot++) {
    const dayNum = slot - firstDayOfWeek + 1;
    const dayOfWeek = slot % 7;
    const isFriday = dayOfWeek === 5;

    if (dayNum < 1 || dayNum > daysInMonth) {
      cellsHtml.push(`<div class="kal-day-cell is-empty"></div>`);
      continue;
    }

    const dateIso = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    const hijri = getHijriDateParts(year, monthIdx, dayNum);
    const dayOccurrences = occurrencesByDate.get(dateIso) || [];
    const count = dayOccurrences.length;
    const isSelected = kalenderState.selectedDateIso === dateIso;

    cellsHtml.push(`
      <div
        class="kal-day-cell ${count > 0 ? 'has-events' : 'no-events'} ${isFriday ? 'is-friday' : ''} ${isSelected ? 'is-selected' : ''}"
        data-kal-select-date="${dateIso}"
        title="Klik untuk melihat kegiatan tanggal ${dayNum} ${BULAN_INDO[monthIdx]} ${year} (${hijri.fullLabel})"
      >
        <div class="kal-day-number ${isSelected ? 'selected-circle' : ''}">${dayNum}</div>
        <div class="kal-day-hijri">${escapeHtml(hijri.shortLabel)}</div>
        ${count > 0 ? `
          <div class="kal-day-event-pill">${count} Kegiatan</div>
        ` : ''}
      </div>
    `);
  }

  return `
    <!-- Barisan 12 Pill Bulan -->
    <div class="kal-month-pills-bar">
      ${BULAN_INDO.map((mName, idx) => `
        <button
          type="button"
          class="kal-month-pill ${idx === monthIdx ? 'active' : ''}"
          data-kal-month="${idx}"
        >
          ${mName}
        </button>
      `).join('')}
    </div>

    <!-- Grid Kalender 7 Hari -->
    <div class="kal-grid-wrapper">
      <div class="kal-weekdays-header">
        <div class="kal-weekday">MINGGU</div>
        <div class="kal-weekday">SENIN</div>
        <div class="kal-weekday">SELASA</div>
        <div class="kal-weekday">RABU</div>
        <div class="kal-weekday">KAMIS</div>
        <div class="kal-weekday is-friday">JUMAT</div>
        <div class="kal-weekday">SABTU</div>
      </div>
      <div class="kal-days-grid">
        ${cellsHtml.join('')}
      </div>
    </div>
  `;
}

/**
 * Render Grid Kalender Tahunan (12 Kartu Bulan dalam 1 Tahun)
 */
function renderYearlyCalendarHtml(occurrencesByDate) {
  const year = kalenderState.year;
  const yearStr = String(year);

  const monthCards = BULAN_INDO.map((mName, mIdx) => {
    const mStr = String(mIdx + 1).padStart(2, '0');
    const prefix = `${yearStr}-${mStr}-`;
    let totalKegInMonth = 0;
    let activeDaysCount = 0;

    for (const [dateIso, list] of occurrencesByDate.entries()) {
      if (dateIso.startsWith(prefix)) {
        totalKegInMonth += list.length;
        activeDaysCount++;
      }
    }

    return `
      <div class="kal-year-month-card ${totalKegInMonth > 0 ? 'has-activity' : ''}" data-kal-open-month="${mIdx}">
        <div class="kal-year-month-top">
          <span class="kal-year-month-name">${mName} ${year}</span>
          <span class="badge ${totalKegInMonth > 0 ? 'badge-indigo' : 'badge-slate'}">${totalKegInMonth} Kegiatan</span>
        </div>
        <div class="kal-year-month-sub">
          ${activeDaysCount > 0 ? `${activeDaysCount} Hari Pelaksanaan Aktif` : 'Belum ada jadwal kegiatan'}
        </div>
        <div class="kal-year-month-link">Buka Kalender ${mName} &rarr;</div>
      </div>
    `;
  });

  return `
    <div class="kal-yearly-grid">
      ${monthCards.join('')}
    </div>
  `;
}

function bindKalenderEvents(container, navigateToTab) {
  // Filter Search
  container.querySelector('#kal-filter-search')?.addEventListener('input', (e) => {
    kalenderState.search = e.target.value;
    const pos = e.target.selectionStart;
    renderKalenderView(container, navigateToTab);
    const inputAfter = container.querySelector('#kal-filter-search');
    if (inputAfter) {
      inputAfter.focus();
      try { inputAfter.setSelectionRange(pos, pos); } catch (_) { }
    }
  });

  // Filter Satker
  container.querySelector('#kal-filter-satker')?.addEventListener('change', (e) => {
    kalenderState.satker = e.target.value;
    kalenderState.subSatker = '';
    renderKalenderView(container, navigateToTab);
  });

  // Filter Sub Satker
  container.querySelector('#kal-filter-subsatker')?.addEventListener('change', (e) => {
    kalenderState.subSatker = e.target.value;
    renderKalenderView(container, navigateToTab);
  });

  // Filter Kepengurusan
  container.querySelector('#kal-filter-kepengurusan')?.addEventListener('change', (e) => {
    kalenderState.kepengurusan = e.target.value;
    if (kalenderState.satker && kalenderState.kepengurusan) {
      const kep = store.getKepengurusanBySatker(kalenderState.satker);
      if (kep !== kalenderState.kepengurusan) {
        kalenderState.satker = '';
        kalenderState.subSatker = '';
      }
    }
    renderKalenderView(container, navigateToTab);
  });

  // Filter Anggaran
  container.querySelector('#kal-filter-anggaran')?.addEventListener('change', (e) => {
    kalenderState.anggaran = e.target.value;
    renderKalenderView(container, navigateToTab);
  });

  // Reset Semua Filter Kalender Kerja
  container.querySelector('#kal-filter-reset')?.addEventListener('click', () => {
    kalenderState.search = '';
    kalenderState.satker = '';
    kalenderState.subSatker = '';
    kalenderState.kepengurusan = '';
    kalenderState.anggaran = '';
    kalenderState.selectedDateIso = '';
    renderKalenderView(container, navigateToTab);
  });

  // Mode Bulanan / Tahunan
  container.querySelectorAll('[data-kal-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      kalenderState.viewMode = btn.getAttribute('data-kal-mode');
      kalenderState.selectedDateIso = '';
      renderKalenderView(container, navigateToTab);
    });
  });

  // Navigasi Tahun
  container.querySelector('#kal-prev-year')?.addEventListener('click', () => {
    kalenderState.userChangedPeriod = true;
    kalenderState.year -= 1;
    kalenderState.selectedDateIso = '';
    renderKalenderView(container, navigateToTab);
  });

  container.querySelector('#kal-next-year')?.addEventListener('click', () => {
    kalenderState.userChangedPeriod = true;
    kalenderState.year += 1;
    kalenderState.selectedDateIso = '';
    renderKalenderView(container, navigateToTab);
  });

  // Klik Pill Bulan
  container.querySelectorAll('[data-kal-month]').forEach(btn => {
    btn.addEventListener('click', () => {
      kalenderState.userChangedPeriod = true;
      kalenderState.monthIdx = parseInt(btn.getAttribute('data-kal-month'), 10);
      kalenderState.selectedDateIso = '';
      renderKalenderView(container, navigateToTab);
    });
  });

  // Klik Kartu Bulan pada Mode Tahunan
  container.querySelectorAll('[data-kal-open-month]').forEach(card => {
    card.addEventListener('click', () => {
      kalenderState.userChangedPeriod = true;
      kalenderState.monthIdx = parseInt(card.getAttribute('data-kal-open-month'), 10);
      kalenderState.viewMode = 'bulanan';
      kalenderState.selectedDateIso = '';
      renderKalenderView(container, navigateToTab);
    });
  });

  // Klik Tanggal di Grid Kalender
  container.querySelectorAll('[data-kal-select-date]').forEach(cell => {
    cell.addEventListener('click', () => {
      const dateIso = cell.getAttribute('data-kal-select-date');
      kalenderState.selectedDateIso = kalenderState.selectedDateIso === dateIso ? '' : dateIso;
      renderKalenderView(container, navigateToTab);
    });
  });

  // Reset Filter Tanggal Spesifik
  container.querySelector('#kal-reset-selected-date')?.addEventListener('click', () => {
    kalenderState.selectedDateIso = '';
    renderKalenderView(container, navigateToTab);
  });

  // Tombol Detail Kegiatan
  container.querySelectorAll('[data-kal-detail-keg]').forEach(btn => {
    btn.addEventListener('click', () => {
      const kegId = btn.getAttribute('data-kal-detail-keg');
      const dateIso = btn.getAttribute('data-kal-detail-date');
      openKalenderKegiatanDetailModal(kegId, dateIso, navigateToTab);
    });
  });
}

/**
 * Modal Detail Kegiatan ketika tombol "Detail" pada Daftar Kegiatan Kalender Kerja diklik
 */
function openKalenderKegiatanDetailModal(kegId, dateIso, navigateToTab) {
  const keg = store.state.kegiatans.find(k => k.id === kegId);
  if (!keg) return;
  const prog = store.state.programs.find(p => p.id === keg.programId);
  const items = store.getRabItemsByKegiatan(keg.id);
  const totalSetahun = store.getAnggaranKegiatan(keg.id);
  const anggaranTanggal = getAnggaranKegiatanOnDate(keg.id, dateIso);
  const kep = store.getKepengurusanBySatker(keg.satker) || '-';

  openModal({
    title: `Detail Jadwal Kegiatan (${formatDateIndo(dateIso, false)})`,
    subtitle: `${keg.satker} • ${keg.subSatker}`,
    size: 'md',
    confirmText: 'Buka Rincian RAB Kegiatan →',
    cancelText: 'Tutup',
    contentHtml: `
      <div class="table-responsive" style="border:1px solid var(--slate-200); border-radius:10px; overflow:hidden; margin-bottom:14px;">
        <table class="keg-meta-table">
          <tbody>
            <tr>
              <th>Tanggal Pelaksanaan</th>
              <td><strong style="color:#4f46e5;">${formatDateIndo(dateIso, false)}</strong> (Total ${keg.tanggalList.length} Jadwal Setahun)</td>
            </tr>
            <tr>
              <th>Satuan Kerja &amp; Wilayah</th>
              <td>${escapeHtml(keg.satker)} <span class="badge badge-indigo" style="margin-left:6px;">${escapeHtml(kep)}</span></td>
            </tr>
            <tr>
              <th>Sub Satuan Kerja (PIC)</th>
              <td>${escapeHtml(keg.subSatker)}</td>
            </tr>
            <tr>
              <th>Program Induk</th>
              <td>${escapeHtml(prog ? prog.nama : '-')}</td>
            </tr>
            <tr>
              <th>Nama Kegiatan</th>
              <td class="font-bold">${escapeHtml(keg.nama)}</td>
            </tr>
            <tr>
              <th>Indikator Capaian</th>
              <td><div class="multiline-cell">${escapeHtml(keg.indikator || '-')}</div></td>
            </tr>
            <tr>
              <th>Sasaran</th>
              <td>${escapeHtml(keg.sasaran || '-')}</td>
            </tr>
            <tr>
              <th>Anggaran Tanggal Ini / Setahun</th>
              <td>
                <strong class="font-mono" style="color:var(--primary-700);">${formatRupiah(anggaranTanggal)}</strong>
                <span class="text-xs text-muted" style="margin-left:8px;">(Total Setahun: ${formatRupiah(totalSetahun)} dari ${items.length} Item RAB)</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    `,
    onConfirm: () => {
      if (navigateToTab) {
        navigateToTab('dppk', { detailKegiatanId: keg.id });
      }
      return true;
    }
  });
}

/**
 * Komponen Multi-Date Picker (Date Keeper) untuk Waktu Pelaksanaan DPPK 2027
 * Mekanisme:
 * 1. Tentukan Tanggal Pelaksanaan Pertama (default mulai Januari 2027)
 * 2. Bisa klik "+ Tambah Tanggal Ini" atau pilih "Isi Cepat Jadwal Rutin":
 *    - Bulanan (10x kecuali Maret & Agustus)
 *    - Dwiwulan, Triwulan, Caturwulan, Semester
 * 3. Hasil daftar tanggal ditampilkan berbaris urut dari atas ke bawah,
 *    dan SETIAP baris tanggal dapat di-EDIT (diubah tanggalnya) maupun di-HAPUS.
 */

import { formatDateIndo } from '../utils/formatters.js?v=202720';

// Bulan libur: Maret (3) dan Agustus (8)
const HOLIDAY_MONTHS = [3, 8];

function buildValidIsoDate(year, month1to12, dayOfMonth) {
  const maxDayInMonth = new Date(year, month1to12, 0).getDate();
  const safeDay = Math.min(dayOfMonth, maxDayInMonth);
  const m = String(month1to12).padStart(2, '0');
  const d = String(safeDay).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

function generateRecurringDatesFromStart(startDateIso, mode) {
  if (!startDateIso || !/^\d{4}-\d{2}-\d{2}$/.test(startDateIso)) {
    startDateIso = '2027-01-10';
  }
  const [yStr, mStr, dStr] = startDateIso.split('-');
  const year = parseInt(yStr, 10) || 2027;
  const startMonth = parseInt(mStr, 10) || 1;
  const day = parseInt(dStr, 10) || 1;

  const stepMap = {
    bulanan: 1,
    dwiwulan: 2,
    triwulan: 3,
    caturwulan: 4,
    semester: 6
  };

  const step = stepMap[mode] || 1;
  const generated = [];

  for (let m = startMonth; m <= 12; m += step) {
    if (HOLIDAY_MONTHS.includes(m)) continue;
    generated.push(buildValidIsoDate(year, m, day));
  }

  return generated;
}

export function createMultiDatePickerWidget(containerEl, initialDates = [], onChange) {
  const uniqueInitial = [...new Set(initialDates)].sort();
  // Setiap item menyimpan { date: 'YYYY-MM-DD', origDate: 'YYYY-MM-DD' | null }
  // - origDate berisi tanggal asli jika tanggal tersebut merupakan tanggal lama (atau hasil edit tanggal lama)
  // - origDate bernilai null jika tanggal tersebut benar-benar baru ditambahkan (+ Tambah Tanggal Ini)
  let dateEntries = uniqueInitial.map(d => ({ date: d, origDate: d }));
  let currentInputDate = dateEntries[0]?.date || '2027-01-10';

  function sortAndDedupeEntries() {
    dateEntries.sort((a, b) => a.date.localeCompare(b.date));
    const seen = new Set();
    dateEntries = dateEntries.filter(entry => {
      if (seen.has(entry.date)) return false;
      seen.add(entry.date);
      return true;
    });
  }

  function getDatesArray() {
    return dateEntries.map(e => e.date);
  }

  function render() {
    const dates = getDatesArray();
    containerEl.innerHTML = `
      <div class="datekeeper-box">
        <div class="form-grid" style="gap:10px; margin-bottom:10px;">
          <!-- LANGKAH 1: PILIH TANGGAL PELAKSANAAN PERTAMA / SATUAN -->
          <div class="form-group col-12">
            <label class="text-xs font-bold" style="color:var(--slate-700);">
              A. Tentukan Tanggal Pelaksanaan Pertama (Tahun 2027)
            </label>
            <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
              <input
                type="date"
                id="dk-single-input"
                class="form-control form-control-sm"
                style="max-width:175px;"
                min="2027-01-01"
                max="2027-12-31"
                value="${currentInputDate}"
              />
              <button type="button" id="dk-add-btn" class="btn btn-secondary btn-sm">
                + Tambah Tanggal Ini
              </button>
              ${dates.length > 0 ? `
                <button type="button" id="dk-clear-btn" class="btn btn-ghost-danger btn-sm" style="margin-left:auto;">
                  Kosongkan Semua
                </button>
              ` : ''}
            </div>
          </div>

          <!-- LANGKAH 2: ISI CEPAT JADWAL RUTIN BERDASARKAN TANGGAL PERTAMA -->
          <div class="form-group col-12">
            <label class="text-xs font-bold" style="color:var(--slate-700);">
              B. Isi Cepat Jadwal Rutin (Berdasarkan Tanggal Pertama di Atas — Libur Maret &amp; Agustus)
            </label>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button type="button" class="btn btn-secondary btn-xs" data-preset="bulanan" title="Rutin setiap bulan (10 kali, kecuali Maret & Agustus)">
                Bulanan (10x Tanpa Mar &amp; Agu)
              </button>
              <button type="button" class="btn btn-secondary btn-xs" data-preset="dwiwulan" title="Rutin setiap 2 bulan sekali dari tanggal pertama">
                Dwiwulan (Tiap 2 Bulan)
              </button>
              <button type="button" class="btn btn-secondary btn-xs" data-preset="triwulan" title="Rutin setiap 3 bulan sekali dari tanggal pertama">
                Triwulan (Tiap 3 Bulan)
              </button>
              <button type="button" class="btn btn-secondary btn-xs" data-preset="caturwulan" title="Rutin setiap 4 bulan sekali dari tanggal pertama">
                Caturwulan (Tiap 4 Bulan)
              </button>
              <button type="button" class="btn btn-secondary btn-xs" data-preset="semester" title="Rutin setiap 6 bulan sekali dari tanggal pertama">
                Semester (Tiap 6 Bulan)
              </button>
            </div>
          </div>
        </div>

        <div class="datekeeper-summary">
          <span>Terpilih: <strong class="badge badge-emerald">${dates.length} Waktu Pelaksanaan</strong></span>
          <span class="text-muted text-xs">Otomatis menjadi acuan Frekuensi (<strong>${dates.length || 1} Kali</strong>) pada RAB</span>
        </div>

        <!-- DAFTAR BARIS TANGGAL (URUT ATAS KE BAWAH, BISA DIEDIT & DIHAPUS) -->
        <div class="datekeeper-rows-list">
          ${dates.length === 0
            ? `<div class="datekeeper-empty">Belum ada tanggal dipilih. Tentukan tanggal di atas lalu klik <strong>+ Tambah Tanggal Ini</strong> atau pilih tombol <strong>Jadwal Rutin (Bulanan / Dwiwulan / Triwulan / Caturwulan / Semester)</strong>.</div>`
            : dates.map((d, index) => `
                <div class="datekeeper-row-item">
                  <div class="datekeeper-row-left">
                    <span class="datekeeper-row-no">${index + 1}</span>
                    <span class="datekeeper-row-label">${formatDateIndo(d, false)}</span>
                  </div>
                  <div class="datekeeper-row-actions">
                    <input
                      type="date"
                      class="form-control form-control-sm datekeeper-row-input"
                      data-edit-index="${index}"
                      min="2027-01-01"
                      max="2027-12-31"
                      value="${d}"
                      title="Ubah tanggal pelaksanaan ke-${index + 1}"
                    />
                    <button
                      type="button"
                      class="btn btn-ghost-danger btn-xs"
                      data-remove-index="${index}"
                      title="Hapus tanggal ini"
                    >
                      Hapus
                    </button>
                  </div>
                </div>
              `).join('')
          }
        </div>
      </div>
    `;

    const inputEl = containerEl.querySelector('#dk-single-input');
    const addBtn = containerEl.querySelector('#dk-add-btn');
    const clearBtn = containerEl.querySelector('#dk-clear-btn');

    inputEl.addEventListener('change', () => {
      if (inputEl.value) {
        currentInputDate = inputEl.value;
      }
    });

    addBtn.addEventListener('click', () => {
      const val = inputEl.value;
      if (val) {
        currentInputDate = val;
        if (!dateEntries.some(e => e.date === val)) {
          // Tanggal baru ditambahkan -> origDate: null agar di RAB lama otomatis non-aktif (enabled: false)
          dateEntries.push({ date: val, origDate: null });
          sortAndDedupeEntries();
          notifyChange();
          render();
        }
      }
    });

    // Tombol Preset Rutin Berdasarkan Tanggal Pertama
    containerEl.querySelectorAll('[data-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-preset');
        const startVal = inputEl.value || currentInputDate || '2027-01-10';
        currentInputDate = startVal;

        const generated = [...new Set(generateRecurringDatesFromStart(startVal, mode))].sort();
        const prevOrigList = dateEntries.map(e => e.origDate).filter(Boolean);
        dateEntries = generated.map((d, idx) => ({
          date: d,
          origDate: prevOrigList.includes(d)
            ? d
            : (idx < prevOrigList.length ? prevOrigList[idx] : null)
        }));
        sortAndDedupeEntries();
        notifyChange();
        render();
      });
    });

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        dateEntries = [];
        notifyChange();
        render();
      });
    }

    // Edit tanggal langsung pada baris ke-i (Mempertahankan origDate agar centang & kuantitas RAB tetap terjaga!)
    containerEl.querySelectorAll('[data-edit-index]').forEach(rowInput => {
      rowInput.addEventListener('change', (e) => {
        const idx = parseInt(rowInput.getAttribute('data-edit-index'), 10);
        const newVal = e.target.value;
        if (newVal && !isNaN(idx) && idx >= 0 && idx < dateEntries.length) {
          dateEntries[idx] = {
            date: newVal,
            origDate: dateEntries[idx].origDate
          };
          sortAndDedupeEntries();
          notifyChange();
          render();
        }
      });
    });

    // Hapus tanggal pada baris ke-i
    containerEl.querySelectorAll('[data-remove-index]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-remove-index'), 10);
        if (!isNaN(idx) && idx >= 0 && idx < dateEntries.length) {
          dateEntries.splice(idx, 1);
          notifyChange();
          render();
        }
      });
    });
  }

  function notifyChange() {
    if (typeof onChange === 'function') {
      onChange(getDatesArray());
    }
  }

  render();

  return {
    getDates: () => getDatesArray(),
    getDateEntries: () => dateEntries.map(e => ({ ...e })),
    setDates: (newDates) => {
      const unique = [...new Set(newDates)].sort();
      dateEntries = unique.map(d => ({ date: d, origDate: d }));
      if (dateEntries[0]) currentInputDate = dateEntries[0].date;
      render();
    }
  };
}

/**
 * Komponen Popup Picker Katalog Barang & Jasa (3.412+ Item dari Sheet KATALOG)
 * Dilengkapi:
 * - Live Search (cari nama barang/jasa atau satuan)
 * - Filter Jenis (Semua / Barang / Jasa)
 * - Pagination (15 / 25 / 50 item per halaman) agar cepat dan tertata
 * - Klik baris atau centang item lalu klik "Pilih Item Katalog"
 */

import { store } from '../state/store.js?v=202712';
import { formatRupiah, escapeHtml } from '../utils/formatters.js?v=202712';

export function openKatalogPickerModal({ currentValue = '', onSelect }) {
  const existing = document.getElementById('katalog-picker-overlay');
  if (existing) existing.remove();

  const allItems = store.getKatalogList();
  let searchQuery = '';
  let filterJenis = '';
  let currentPage = 1;
  let pageSize = 15;
  let selectedItem = allItems.find(it => it.nama.toLowerCase() === String(currentValue || '').toLowerCase()) || null;

  const overlay = document.createElement('div');
  overlay.id = 'katalog-picker-overlay';
  overlay.className = 'modal-overlay';
  overlay.style.zIndex = '130'; // Di atas modal RAB utama

  overlay.innerHTML = `
    <div class="modal-card modal-lg" role="dialog" aria-modal="true" style="max-width:880px;">
      <div class="modal-header" style="background:var(--slate-50);">
        <div>
          <h3 class="modal-title">Pilih dari Katalog Barang &amp; Jasa (${allItems.length.toLocaleString('id-ID')} Item)</h3>
          <p class="modal-subtitle">Cari nama item belanja, centang baris yang diinginkan, lalu klik tombol <strong>Pilih Item</strong></p>
        </div>
        <button type="button" class="modal-close-btn" id="kp-close-top" aria-label="Tutup">&times;</button>
      </div>

      <!-- FILTER & SEARCH BAR -->
      <div style="padding:12px 20px; border-bottom:1px solid var(--border-color); background:#fff; display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
        <div style="flex:1; min-width:240px; position:relative;">
          <input
            type="search"
            id="kp-search-input"
            class="form-control"
            placeholder="Ketik nama barang / jasa (contoh: Mamiri, Kabel LAN, Sertifikat, Sound, ATK)..."
            autofocus
          />
        </div>
        <select id="kp-filter-jenis" class="form-control" style="width:155px;">
          <option value="">Semua Jenis</option>
          <option value="Barang">Barang</option>
          <option value="Jasa">Jasa</option>
        </select>
        <select id="kp-page-size" class="form-control" style="width:135px;">
          <option value="15">15 / halaman</option>
          <option value="25">25 / halaman</option>
          <option value="50">50 / halaman</option>
        </select>
      </div>

      <!-- TABEL KATALOG DENGAN PAGINATION -->
      <div class="modal-body" style="padding:0; max-height:430px; overflow-y:auto;">
        <div class="table-responsive">
          <table class="data-table" id="kp-table">
            <thead style="position:sticky; top:0; z-index:5;">
              <tr>
                <th style="width:46px;" class="text-center">PILIH</th>
                <th style="width:55px;" class="text-center">NO</th>
                <th>NAMA BARANG &amp; JASA</th>
                <th style="width:95px;" class="text-center">JENIS</th>
                <th style="width:95px;" class="text-center">SATUAN</th>
                <th style="width:140px;" class="text-right">BIAYA DEFAULT</th>
                <th style="width:150px;" class="text-right">MAKS. KEWAJARAN</th>
              </tr>
            </thead>
            <tbody id="kp-tbody"></tbody>
          </table>
        </div>
      </div>

      <!-- PAGINATION & FOOTER -->
      <div class="modal-footer" style="justify-content:space-between; flex-wrap:wrap; gap:12px;">
        <div style="display:flex; align-items:center; gap:8px;" id="kp-pagination-controls"></div>
        <div style="display:flex; align-items:center; gap:10px;">
          <span class="text-xs" id="kp-selected-preview" style="color:var(--primary-800); font-weight:600;"></span>
          <button type="button" class="btn btn-secondary" id="kp-cancel-btn">Batal</button>
          <button type="button" class="btn btn-primary" id="kp-confirm-btn" disabled>Pilih Item Katalog</button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  const searchInput = overlay.querySelector('#kp-search-input');
  const jenisSelect = overlay.querySelector('#kp-filter-jenis');
  const pageSizeSelect = overlay.querySelector('#kp-page-size');
  const tbody = overlay.querySelector('#kp-tbody');
  const paginationEl = overlay.querySelector('#kp-pagination-controls');
  const selectedPreviewEl = overlay.querySelector('#kp-selected-preview');
  const confirmBtn = overlay.querySelector('#kp-confirm-btn');

  function getFilteredItems() {
    const q = searchQuery.trim().toLowerCase();
    return allItems.filter(it => {
      if (filterJenis && (it.jenis || '').toLowerCase() !== filterJenis.toLowerCase()) return false;
      if (!q) return true;
      return (
        it.nama.toLowerCase().includes(q) ||
        (it.satuanDefault || '').toLowerCase().includes(q) ||
        String(it.no || '').includes(q)
      );
    });
  }

  function updateFooterPreview() {
    if (selectedItem) {
      selectedPreviewEl.innerHTML = `Terpilih: <strong>${escapeHtml(selectedItem.nama)}</strong> (${formatRupiah(selectedItem.hargaDefault)} / ${escapeHtml(selectedItem.satuanDefault)})`;
      confirmBtn.disabled = false;
    } else {
      selectedPreviewEl.textContent = 'Belum ada item dicentang';
      confirmBtn.disabled = true;
    }
  }

  function renderTableAndPagination() {
    const filtered = getFilteredItems();
    const totalItems = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;

    const startIdx = (currentPage - 1) * pageSize;
    const pageItems = filtered.slice(startIdx, startIdx + pageSize);

    if (pageItems.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" class="text-center" style="padding:36px; color:var(--text-muted);">
            Tidak ditemukan item katalog dengan kata kunci <strong>"${escapeHtml(searchQuery)}"</strong>.
          </td>
        </tr>
      `;
    } else {
      tbody.innerHTML = pageItems.map((it, idx) => {
        const isChecked = selectedItem && selectedItem.nama === it.nama && selectedItem.no === it.no;
        return `
          <tr
            class="kp-row"
            data-kp-idx="${startIdx + idx}"
            style="cursor:pointer; ${isChecked ? 'background:var(--primary-50);' : ''}"
          >
            <td class="text-center">
              <input
                type="checkbox"
                class="kp-checkbox"
                data-kp-check="${startIdx + idx}"
                ${isChecked ? 'checked' : ''}
                style="width:16px; height:16px; accent-color:var(--primary-600); cursor:pointer;"
              />
            </td>
            <td class="text-center font-mono text-xs text-muted">${it.no || (startIdx + idx + 1)}</td>
            <td class="font-bold" style="color:var(--slate-900);">${escapeHtml(it.nama)}</td>
            <td class="text-center">
              <span class="badge ${it.jenis === 'Jasa' ? 'badge-indigo' : 'badge-slate'}">${escapeHtml(it.jenis || 'Barang')}</span>
            </td>
            <td class="text-center">${escapeHtml(it.satuanDefault)}</td>
            <td class="text-right font-mono font-bold" style="color:var(--primary-700);">${formatRupiah(it.hargaDefault)}</td>
            <td class="text-right font-mono text-xs text-muted">${it.maksBiaya ? formatRupiah(it.maksBiaya) : '-'}</td>
          </tr>
        `;
      }).join('');
    }

    // Bind klik pada baris atau checkbox
    tbody.querySelectorAll('.kp-row').forEach(row => {
      row.addEventListener('click', (e) => {
        const idx = parseInt(row.getAttribute('data-kp-idx'), 10);
        const item = filtered[idx];
        if (!item) return;
        selectedItem = item;
        renderTableAndPagination();
        updateFooterPreview();
      });

      // Double click pada baris langsung pilih
      row.addEventListener('dblclick', () => {
        const idx = parseInt(row.getAttribute('data-kp-idx'), 10);
        const item = filtered[idx];
        if (item && onSelect) {
          onSelect(item);
          closePicker();
        }
      });
    });

    // Render Pagination Controls
    paginationEl.innerHTML = `
      <button type="button" class="btn btn-secondary btn-xs" id="kp-first" ${currentPage <= 1 ? 'disabled' : ''}>&laquo; Awal</button>
      <button type="button" class="btn btn-secondary btn-xs" id="kp-prev" ${currentPage <= 1 ? 'disabled' : ''}>&lsaquo; Sebelumnya</button>
      <span class="text-xs" style="padding:0 6px;">
        Halaman <strong>${currentPage}</strong> dari <strong>${totalPages}</strong>
        <span class="text-muted">(${totalItems.toLocaleString('id-ID')} item)</span>
      </span>
      <button type="button" class="btn btn-secondary btn-xs" id="kp-next" ${currentPage >= totalPages ? 'disabled' : ''}>Berikutnya &rsaquo;</button>
      <button type="button" class="btn btn-secondary btn-xs" id="kp-last" ${currentPage >= totalPages ? 'disabled' : ''}>Akhir &raquo;</button>
    `;

    paginationEl.querySelector('#kp-first')?.addEventListener('click', () => { currentPage = 1; renderTableAndPagination(); });
    paginationEl.querySelector('#kp-prev')?.addEventListener('click', () => { currentPage--; renderTableAndPagination(); });
    paginationEl.querySelector('#kp-next')?.addEventListener('click', () => { currentPage++; renderTableAndPagination(); });
    paginationEl.querySelector('#kp-last')?.addEventListener('click', () => { currentPage = totalPages; renderTableAndPagination(); });
  }

  function closePicker() {
    overlay.remove();
  }

  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value;
    currentPage = 1;
    renderTableAndPagination();
  });

  jenisSelect.addEventListener('change', () => {
    filterJenis = jenisSelect.value;
    currentPage = 1;
    renderTableAndPagination();
  });

  pageSizeSelect.addEventListener('change', () => {
    pageSize = parseInt(pageSizeSelect.value, 10) || 15;
    currentPage = 1;
    renderTableAndPagination();
  });

  overlay.querySelector('#kp-close-top').addEventListener('click', closePicker);
  overlay.querySelector('#kp-cancel-btn').addEventListener('click', closePicker);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closePicker();
  });

  confirmBtn.addEventListener('click', () => {
    if (selectedItem && onSelect) {
      onSelect(selectedItem);
      closePicker();
    }
  });

  renderTableAndPagination();
  updateFooterPreview();
}

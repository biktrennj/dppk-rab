/**
 * Fitur 4: Modul Master Data (Satuan Kerja & Sub Satuan Kerja Paten + Katalog 3.412 Barang & Jasa)
 * Menampilkan:
 * 1. 11 Satuan Kerja & 47 Sub Satuan Kerja Paten (Baku)
 * 2. Tabel Katalog Barang & Jasa dari Sheet KATALOG (3.412+ Item) lengkap dengan Search & Pagination
 */

import { store } from '../state/store.js?v=202709';
import { formatRupiah, escapeHtml } from '../utils/formatters.js?v=202709';

let masterKatalogState = {
  search: '',
  jenis: '',
  page: 1,
  pageSize: 15
};

export function renderMasterDataView(container) {
  const satkerList = store.getSatkerList();
  const totalSubSatker = satkerList.reduce((acc, s) => acc + s.subSatkers.length, 0);
  const allKatalog = store.getKatalogList();

  container.innerHTML = `
    <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(440px, 1fr)); gap:20px;">
      <!-- KARTU 1: SATUAN KERJA & SUB SATUAN KERJA PATEN -->
      <div class="surface-card" style="margin-bottom:0;">
        <div class="card-header">
          <div>
            <div style="display:flex; align-items:center; gap:8px;">
              <h3 class="card-title">Master Satuan Kerja &amp; Sub Satuan Kerja</h3>
              <span class="badge badge-emerald">DATA PATEN / BAKU</span>
            </div>
            <p class="card-subtitle">
              Terdiri dari <strong>${satkerList.length} Satuan Kerja</strong> dan <strong>${totalSubSatker} Sub Satuan Kerja</strong> resmi.
            </p>
          </div>
        </div>
        <div class="card-body" style="max-height:680px; overflow-y:auto;">
          <div style="display:flex; flex-direction:column; gap:12px;">
            ${satkerList.map((satker, idx) => `
              <div style="border:1px solid var(--slate-200); border-radius:10px; padding:13px 15px; background:var(--slate-50);">
                <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:8px;">
                  <div style="font-weight:700; color:var(--slate-900); font-size:13.5px; display:flex; align-items:center; gap:8px;">
                    <span class="font-mono text-xs" style="background:var(--slate-200); padding:2px 7px; border-radius:5px;">${idx + 1}</span>
                    <span>${escapeHtml(satker.nama)}</span>
                  </div>
                  <span class="badge badge-indigo">${satker.subSatkers.length} Sub Satker</span>
                </div>
                <div style="display:flex; flex-wrap:wrap; gap:6px;">
                  ${satker.subSatkers.map(sub => `
                    <span class="date-chip" style="background:#ffffff; border-color:var(--slate-200); color:var(--slate-800);">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--primary-600)" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                      ${escapeHtml(sub)}
                    </span>
                  `).join('')}
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>

      <!-- KARTU 2: KATALOG BARANG & JASA DARI SHEET KATALOG (DENGAN PAGINATION) -->
      <div class="surface-card" style="margin-bottom:0;">
        <div class="card-header">
          <div>
            <div style="display:flex; align-items:center; gap:8px;">
              <h3 class="card-title">Master Katalog Barang &amp; Jasa (Sheet KATALOG)</h3>
              <span class="badge badge-indigo">${allKatalog.length.toLocaleString('id-ID')} Item</span>
            </div>
            <p class="card-subtitle">Sumber data popup pilihan Item Belanja pada saat pengisian RAB</p>
          </div>
        </div>

        <div class="filter-bar">
          <div class="filter-group">
            <input
              type="search"
              id="mk-search"
              class="form-control form-control-sm"
              placeholder="Cari dari ${allKatalog.length.toLocaleString('id-ID')} item katalog..."
              value="${escapeHtml(masterKatalogState.search)}"
            />
            <select id="mk-jenis" class="form-control form-control-sm" style="max-width:140px;">
              <option value="">Semua Jenis</option>
              <option value="Barang" ${masterKatalogState.jenis === 'Barang' ? 'selected' : ''}>Barang</option>
              <option value="Jasa" ${masterKatalogState.jenis === 'Jasa' ? 'selected' : ''}>Jasa</option>
            </select>
          </div>
        </div>

        <div id="mk-table-mount"></div>
      </div>
    </div>
  `;

  const searchEl = container.querySelector('#mk-search');
  const jenisEl = container.querySelector('#mk-jenis');
  const mountEl = container.querySelector('#mk-table-mount');

  function renderKatalogTable() {
    const q = masterKatalogState.search.trim().toLowerCase();
    const filtered = allKatalog.filter(it => {
      if (masterKatalogState.jenis && (it.jenis || '').toLowerCase() !== masterKatalogState.jenis.toLowerCase()) return false;
      if (!q) return true;
      return (
        it.nama.toLowerCase().includes(q) ||
        (it.satuanDefault || '').toLowerCase().includes(q)
      );
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / masterKatalogState.pageSize));
    if (masterKatalogState.page > totalPages) masterKatalogState.page = totalPages;
    if (masterKatalogState.page < 1) masterKatalogState.page = 1;

    const start = (masterKatalogState.page - 1) * masterKatalogState.pageSize;
    const pageItems = filtered.slice(start, start + masterKatalogState.pageSize);

    mountEl.innerHTML = `
      <div class="table-responsive" style="max-height:520px; overflow-y:auto;">
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:55px;" class="text-center">NO</th>
              <th>NAMA BARANG &amp; JASA</th>
              <th class="text-center">JENIS</th>
              <th class="text-center">SATUAN</th>
              <th class="text-right">BIAYA DEFAULT</th>
              <th class="text-right">MAKS. KEWAJARAN</th>
            </tr>
          </thead>
          <tbody>
            ${pageItems.map(it => `
              <tr>
                <td class="text-center font-mono text-xs text-muted">${it.no}</td>
                <td class="font-bold">${escapeHtml(it.nama)}</td>
                <td class="text-center"><span class="badge ${it.jenis === 'Jasa' ? 'badge-indigo' : 'badge-slate'}">${escapeHtml(it.jenis)}</span></td>
                <td class="text-center">${escapeHtml(it.satuanDefault)}</td>
                <td class="text-right font-mono font-bold" style="color:var(--primary-700);">${formatRupiah(it.hargaDefault)}</td>
                <td class="text-right font-mono text-xs text-muted">${formatRupiah(it.maksBiaya || 0)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
      <div style="padding:12px 16px; border-top:1px solid var(--border-color); background:var(--slate-50); display:flex; align-items:center; justify-content:space-between;">
        <button type="button" class="btn btn-secondary btn-xs" id="mk-prev" ${masterKatalogState.page <= 1 ? 'disabled' : ''}>&lsaquo; Sebelumnya</button>
        <span class="text-xs">Halaman <strong>${masterKatalogState.page}</strong> dari <strong>${totalPages}</strong> (${filtered.length.toLocaleString('id-ID')} item)</span>
        <button type="button" class="btn btn-secondary btn-xs" id="mk-next" ${masterKatalogState.page >= totalPages ? 'disabled' : ''}>Berikutnya &rsaquo;</button>
      </div>
    `;

    mountEl.querySelector('#mk-prev')?.addEventListener('click', () => {
      masterKatalogState.page--;
      renderKatalogTable();
    });
    mountEl.querySelector('#mk-next')?.addEventListener('click', () => {
      masterKatalogState.page++;
      renderKatalogTable();
    });
  }

  searchEl.addEventListener('input', () => {
    masterKatalogState.search = searchEl.value;
    masterKatalogState.page = 1;
    renderKatalogTable();
  });

  jenisEl.addEventListener('change', () => {
    masterKatalogState.jenis = jenisEl.value;
    masterKatalogState.page = 1;
    renderKatalogTable();
  });

  renderKatalogTable();
}

/**
 * Fitur 5: Modul Master Data (Satuan Kerja & Sub Satuan Kerja Paten + Katalog 3.412+ Barang & Jasa)
 * Menampilkan:
 * 1. 11 Satuan Kerja & 47 Sub Satuan Kerja Paten (Baku)
 * 2. Tabel Katalog Barang & Jasa dari Sheet KATALOG (3.412+ Item) lengkap dengan:
 *    - Search & Filter Jenis (Barang / Jasa)
 *    - Pagination
 *    - Tambah (+ Add), Ubah (Edit), & Hapus (Remove) Item Katalog (khusus Admin)
 */

import { store } from '../state/store.js?v=202718';
import { formatRupiah, escapeHtml } from '../utils/formatters.js?v=202718';
import { openModal, openConfirmModal } from '../components/modal.js?v=202718';
import { showToast } from '../components/toast.js?v=202718';
import { pushToGoogleSheets } from '../services/googleSheetsService.js?v=202718';

let masterKatalogState = {
  search: '',
  jenis: '',
  page: 1,
  pageSize: 15
};

function autoSyncKatalogToCloud() {
  // Auto-sync sudah otomatis ditangani oleh store.subscribe -> scheduleAutoPushToGoogleSheets()
}

export function renderMasterDataView(container) {
  const satkerList = store.getSatkerList();
  const totalSubSatker = satkerList.reduce((acc, s) => acc + s.subSatkers.length, 0);
  const allKatalog = store.getKatalogList();
  const isAdmin = store.isAdmin();

  container.innerHTML = `
    <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(460px, 1fr)); gap:20px;">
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

      <!-- KARTU 2: KATALOG BARANG & JASA DARI SHEET KATALOG (DENGAN CRUD & PAGINATION) -->
      <div class="surface-card" style="margin-bottom:0;">
        <div class="card-header">
          <div>
            <div style="display:flex; align-items:center; gap:8px;">
              <h3 class="card-title">Master Katalog Barang &amp; Jasa (Sheet KATALOG)</h3>
              <span class="badge badge-indigo" id="mk-total-badge">${allKatalog.length.toLocaleString('id-ID')} Item</span>
            </div>
            <p class="card-subtitle">Sumber data popup pilihan Item Belanja pada saat pengisian RAB</p>
          </div>
          ${isAdmin ? `
            <button type="button" class="btn btn-primary btn-sm" id="btn-add-katalog-item">
              + Tambah Item Katalog
            </button>
          ` : ''}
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
  const totalBadgeEl = container.querySelector('#mk-total-badge');

  container.querySelector('#btn-add-katalog-item')?.addEventListener('click', () => {
    openKatalogFormModal(null, () => {
      masterKatalogState.page = 1;
      renderKatalogTable();
      autoSyncKatalogToCloud();
    });
  });

  function renderKatalogTable() {
    const currentKatalog = store.getKatalogList();
    if (totalBadgeEl) {
      totalBadgeEl.textContent = `${currentKatalog.length.toLocaleString('id-ID')} Item`;
    }

    const q = masterKatalogState.search.trim().toLowerCase();
    const filtered = currentKatalog.filter(it => {
      if (masterKatalogState.jenis && (it.jenis || '').toLowerCase() !== masterKatalogState.jenis.toLowerCase()) return false;
      if (!q) return true;
      return (
        String(it.nama || '').toLowerCase().includes(q) ||
        String(it.satuanDefault || '').toLowerCase().includes(q) ||
        String(it.no || '').includes(q)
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
          <thead style="position:sticky; top:0; z-index:3;">
            <tr>
              <th style="width:55px;" class="text-center">NO</th>
              <th>NAMA BARANG &amp; JASA</th>
              <th class="text-center">JENIS</th>
              <th class="text-center">SATUAN</th>
              <th class="text-right">BIAYA DEFAULT</th>
              <th class="text-right">MAKS. KEWAJARAN</th>
              ${isAdmin ? `<th style="width:115px;" class="text-center">AKSI</th>` : ''}
            </tr>
          </thead>
          <tbody>
            ${pageItems.length === 0 ? `
              <tr>
                <td colspan="${isAdmin ? 7 : 6}" class="text-center" style="padding:32px; color:var(--text-muted);">
                  Tidak ditemukan item katalog yang sesuai pencarian.
                </td>
              </tr>
            ` : pageItems.map(it => `
              <tr>
                <td class="text-center font-mono text-xs text-muted">${it.no}</td>
                <td class="font-bold">${escapeHtml(it.nama)}</td>
                <td class="text-center"><span class="badge ${it.jenis === 'Jasa' ? 'badge-indigo' : 'badge-slate'}">${escapeHtml(it.jenis)}</span></td>
                <td class="text-center">${escapeHtml(it.satuanDefault)}</td>
                <td class="text-right font-mono font-bold" style="color:var(--primary-700);">${formatRupiah(it.hargaDefault)}</td>
                <td class="text-right font-mono text-xs text-muted">${formatRupiah(it.maksBiaya || 0)}</td>
                ${isAdmin ? `
                  <td class="text-center">
                    <div style="display:flex; gap:4px; justify-content:center;">
                      <button type="button" class="btn btn-secondary btn-xs" data-edit-kat="${it.no}">Edit</button>
                      <button type="button" class="btn btn-ghost-danger btn-xs" data-del-kat="${it.no}" title="Hapus Item Katalog">&times;</button>
                    </div>
                  </td>
                ` : ''}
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

    mountEl.querySelectorAll('[data-edit-kat]').forEach(btn => {
      btn.addEventListener('click', () => {
        const no = Number(btn.getAttribute('data-edit-kat'));
        const item = store.getKatalogList().find(k => Number(k.no) === no);
        if (item) {
          openKatalogFormModal(item, () => {
            renderKatalogTable();
            autoSyncKatalogToCloud();
          });
        }
      });
    });

    mountEl.querySelectorAll('[data-del-kat]').forEach(btn => {
      btn.addEventListener('click', () => {
        const no = Number(btn.getAttribute('data-del-kat'));
        const item = store.getKatalogList().find(k => Number(k.no) === no);
        if (!item) return;
        openConfirmModal({
          title: 'Hapus Item Master Katalog?',
          messageHtml: 'Apakah Anda yakin ingin menghapus item barang/jasa ini dari Master Katalog?',
          targetName: `No. ${item.no} — ${escapeHtml(item.nama)}`,
          subDetail: `${escapeHtml(item.jenis)} • Satuan: ${escapeHtml(item.satuanDefault)} • Biaya Default: ${formatRupiah(item.hargaDefault)}`,
          warningText: 'Item ini tidak akan muncul lagi di daftar pilihan Katalog saat menambah RAB baru.',
          confirmText: 'Ya, Hapus Katalog',
          onConfirm: () => {
            store.deleteKatalogSheetItem(no);
            showToast(`Item "${item.nama}" berhasil dihapus dari Katalog!`, 'info');
            renderKatalogTable();
            autoSyncKatalogToCloud();
          }
        });
      });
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

/**
 * Modal Tambah / Edit Item Master Katalog Barang & Jasa
 */
function openKatalogFormModal(existingKat = null, onSaved) {
  const list = store.getKatalogList();
  const maxNo = list.reduce((max, it) => Math.max(max, Number(it.no) || 0), 0);
  const displayNo = existingKat ? existingKat.no : (maxNo + 1);
  const satuanOptions = store.getKatalogSatuanOptions();
  const currentSatuan = existingKat ? existingKat.satuanDefault : 'Unit';
  if (currentSatuan && !satuanOptions.includes(currentSatuan)) {
    satuanOptions.unshift(currentSatuan);
  }

  openModal({
    title: existingKat ? `Edit Item Katalog (No. ${existingKat.no})` : 'Tambah Item Katalog Baru',
    subtitle: 'Kelola standar barang/jasa, satuan, biaya default, dan batas maksimal kewajaran biaya',
    size: 'md',
    contentHtml: `
      <div class="form-grid">
        <div class="form-group col-4">
          <label class="form-label">1. No. Katalog (Otomatis)</label>
          <input
            type="text"
            id="kat-modal-no"
            class="form-control font-mono font-bold"
            value="${escapeHtml(displayNo)}"
            readonly
            style="background:var(--slate-100); color:var(--slate-600); cursor:not-allowed;"
          />
        </div>

        <div class="form-group col-4">
          <label class="form-label">2. Jenis Belanja *</label>
          <select id="kat-modal-jenis" class="form-control">
            <option value="Barang" ${(!existingKat || existingKat.jenis !== 'Jasa') ? 'selected' : ''}>Barang</option>
            <option value="Jasa" ${(existingKat && existingKat.jenis === 'Jasa') ? 'selected' : ''}>Jasa</option>
          </select>
        </div>

        <div class="form-group col-4">
          <label class="form-label">3. Satuan *</label>
          <select id="kat-modal-satuan" class="form-control">
            ${satuanOptions.map(s => `<option value="${escapeHtml(s)}" ${s === currentSatuan ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
          </select>
        </div>

        <div class="form-group col-12">
          <label class="form-label">4. Nama Barang &amp; Jasa *</label>
          <input
            type="text"
            id="kat-modal-nama"
            class="form-control"
            value="${escapeHtml(existingKat ? existingKat.nama : '')}"
            placeholder="Contoh: Paket Konsumsi Rapat / Banner Kegiatan..."
            autofocus
          />
        </div>

        <div class="form-group col-6">
          <label class="form-label">5. Biaya Default / Harga Satuan (Rp) *</label>
          <input
            type="number"
            id="kat-modal-harga"
            class="form-control font-mono font-bold"
            min="0"
            step="500"
            value="${existingKat ? existingKat.hargaDefault : 10000}"
          />
        </div>

        <div class="form-group col-6">
          <label class="form-label">6. Maks. Kewajaran Biaya (Rp) *</label>
          <input
            type="number"
            id="kat-modal-maks"
            class="form-control font-mono font-bold"
            min="0"
            step="500"
            value="${existingKat ? (existingKat.maksBiaya || existingKat.hargaDefault) : 15000}"
          />
          <span class="form-hint">Batas harga satuan tertinggi yang diizinkan saat input RAB.</span>
        </div>
      </div>
    `,
    onConfirm: (overlay) => {
      const nama = overlay.querySelector('#kat-modal-nama').value.trim();
      const jenis = overlay.querySelector('#kat-modal-jenis').value;
      const satuanDefault = overlay.querySelector('#kat-modal-satuan').value;
      const hargaDefault = Number(overlay.querySelector('#kat-modal-harga').value) || 0;
      const maksBiaya = Number(overlay.querySelector('#kat-modal-maks').value) || 0;

      if (!nama) {
        showToast('Nama Barang & Jasa wajib diisi!', 'error');
        return false;
      }
      if (maksBiaya < hargaDefault) {
        showToast('Maks. Kewajaran Biaya tidak boleh lebih kecil dari Biaya Default!', 'error');
        return false;
      }

      try {
        if (existingKat) {
          store.updateKatalogSheetItem(existingKat.no, {
            nama,
            jenis,
            satuanDefault,
            hargaDefault,
            maksBiaya
          });
          showToast(`Item Katalog "${nama}" berhasil diperbarui!`, 'success');
        } else {
          store.addKatalogSheetItem({
            nama,
            jenis,
            satuanDefault,
            hargaDefault,
            maksBiaya
          });
          showToast(`Item Katalog "${nama}" berhasil ditambahkan!`, 'success');
        }
        if (onSaved) onSaved();
        return true;
      } catch (err) {
        showToast(err.message, 'error');
        return false;
      }
    }
  });
}

/**
 * Fitur 1: Dashboard Ringkasan & Analisa Perencanaan (DPPK & RAB)
 * Menampilkan KPI Total Anggaran, Total Program, Kegiatan, Item RAB,
 * Distribusi Anggaran per Kegiatan, dan Shortcut Cepat ke DPPK / RAB.
 */

import { store } from '../state/store.js?v=202705';
import { formatRupiah, formatNumber, formatDateIndo, escapeHtml } from '../utils/formatters.js?v=202705';

export function renderDashboardView(container, navigateToTab) {
  const { programs, kegiatans, rabItems } = store.state;
  const grandTotal = store.getGrandTotalAnggaran();
  const totalJadwal = kegiatans.reduce((acc, k) => acc + (Array.isArray(k.tanggalList) ? k.tanggalList.length : 0), 0);

  const hasAnySasaran = kegiatans.some(k => String(k.sasaran || '').trim().length > 0);
  const kegiatanStats = kegiatans.map(k => {
    const anggaran = store.getAnggaranKegiatan(k.id);
    const items = store.getRabItemsByKegiatan(k.id);
    const tanggalList = Array.isArray(k.tanggalList) ? k.tanggalList : [];
    const pct = grandTotal > 0 ? Math.round((anggaran / grandTotal) * 1000) / 10 : 0;
    return {
      ...k,
      tanggalList,
      anggaran,
      itemCount: items.length,
      pct
    };
  });

  container.innerHTML = `
    <!-- 3 SHAPE KPI BANNER CARDS -->
    <div class="shape-kpi-grid">
      <div class="shape-kpi-card shape-blue">
        <div>
          <div class="shape-kpi-label">TOTAL PROGRAM</div>
          <div class="shape-kpi-value">${formatNumber(programs.length)}</div>
        </div>
        <div class="shape-kpi-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>
        </div>
      </div>

      <div class="shape-kpi-card shape-green">
        <div>
          <div class="shape-kpi-label">TOTAL KEGIATAN (${formatNumber(totalJadwal)} JADWAL)</div>
          <div class="shape-kpi-value">${formatNumber(kegiatans.length)}</div>
        </div>
        <div class="shape-kpi-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
        </div>
      </div>

      <div class="shape-kpi-card shape-orange">
        <div>
          <div class="shape-kpi-label">TOTAL ANGGARAN (${formatNumber(rabItems.length)} ITEM RAB)</div>
          <div class="shape-kpi-value">${formatRupiah(grandTotal)}</div>
        </div>
        <div class="shape-kpi-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/></svg>
        </div>
      </div>
    </div>

    <!-- ALUR LOGIKA RUMUS DPPK <-> RAB <-> KALENDER KERJA -->
    <div class="surface-card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Alur Kerja &amp; Integrasi Otomatis DPPK &harr; RAB &harr; Kalender Kerja</h3>
          <p class="card-subtitle">Klik salah satu tombol di kanan untuk langsung mengelola data perencanaan</p>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-sm" id="dash-go-dppk">Buka Data DPPK &rarr;</button>
          <button type="button" class="btn btn-secondary btn-sm" id="dash-go-kalender">Buka Kalender Kerja &rarr;</button>
          <button type="button" class="btn btn-primary btn-sm" id="dash-go-rab">Buka Rincian RAB &rarr;</button>
        </div>
      </div>
      <div class="card-body">
        <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap:14px;">
          <div style="padding:14px; border:1px solid var(--slate-200); border-radius:10px; background:var(--slate-50);">
            <span class="badge badge-indigo">Langkah 1 &bull; DPPK</span>
            <h4 style="margin-top:8px; font-size:13.5px;">Program Lintas Satker</h4>
            <p class="text-muted text-xs" style="margin-top:4px;">Tambahkan <strong>Program</strong> (No/Kode &amp; Nama Program) yang dapat digunakan oleh berbagai Satuan Kerja.</p>
          </div>
          <div style="padding:14px; border:1px solid var(--slate-200); border-radius:10px; background:var(--slate-50);">
            <span class="badge badge-emerald">Langkah 2 &bull; Kegiatan &amp; Jadwal</span>
            <h4 style="margin-top:8px; font-size:13.5px;">Kegiatan &amp; Multi-Tanggal</h4>
            <p class="text-muted text-xs" style="margin-top:4px;">Pilih <strong>Satuan Kerja</strong> &amp; <strong>Sub Satuan Kerja</strong>, isi Indikator, Sasaran, dan pilih jadwal tanggal (otomatis tampil di <strong>Kalender Kerja</strong>).</p>
          </div>
          <div style="padding:14px; border:1px solid var(--slate-200); border-radius:10px; background:var(--slate-50);">
            <span class="badge badge-amber">Langkah 3 &bull; Katalog &amp; RAB</span>
            <h4 style="margin-top:8px; font-size:13.5px;">Katalog 3.412+ Item &amp; Kuantitas</h4>
            <p class="text-muted text-xs" style="margin-top:4px;">Pilih item belanja dari popup <strong>Katalog Ber-Pagination</strong>, lalu centang dan atur kuantitas per tanggal pelaksanaan.</p>
          </div>
          <div style="padding:14px; border:1px solid var(--slate-200); border-radius:10px; background:var(--slate-50);">
            <span class="badge badge-rose">Langkah 4 &bull; Rekap &amp; Sync Sheet</span>
            <h4 style="margin-top:8px; font-size:13.5px;">Rumus Otomatis &amp; Cloud Sync</h4>
            <p class="text-muted text-xs" style="margin-top:4px;"><code>Volume = Kuantitas &times; Frekuensi</code>, <code>Jumlah = Volume &times; Harga</code>. Total RAB otomatis mengisi <strong>Anggaran DPPK</strong> &amp; Google Sheet.</p>
          </div>
        </div>
      </div>
    </div>

    <!-- REKAPITULASI ANGGARAN PER KEGIATAN -->
    <div class="surface-card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Rekapitulasi Anggaran Kegiatan &amp; Jadwal Pelaksanaan</h3>
          <p class="card-subtitle">Perbandingan alokasi anggaran dan frekuensi pelaksanaan masing-masing kegiatan</p>
        </div>
      </div>
      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:70px;">Kode</th>
              <th>Kegiatan</th>
              <th style="${hasAnySasaran ? 'min-width:150px;' : 'width:1%; white-space:nowrap;'}" class="${hasAnySasaran ? '' : 'text-center'}">Sasaran</th>
              <th style="width:155px;" class="text-center">Jadwal Pelaksanaan</th>
              <th style="width:110px;" class="text-center">Item RAB</th>
              <th style="width:170px;" class="text-right">Total Anggaran</th>
              <th style="width:120px;" class="text-center">Aksi Cepat</th>
            </tr>
          </thead>
          <tbody>
            ${kegiatanStats.map(k => `
              <tr>
                <td class="font-mono font-bold">${escapeHtml(k.kode)}</td>
                <td>
                  <div class="font-bold" style="color:var(--slate-900);">${escapeHtml(k.nama)}</div>
                  <div class="text-muted text-xs" style="margin-top:2px;">${escapeHtml(k.satker)} &bull; ${escapeHtml(k.subSatker)}</div>
                  ${k.pct > 0 ? `
                    <div style="margin-top:6px; background:var(--slate-200); height:5px; border-radius:99px; overflow:hidden; max-width:280px;">
                      <div style="width:${Math.min(k.pct, 100)}%; background:var(--primary-500); height:100%;"></div>
                    </div>
                  ` : ''}
                </td>
                <td class="${String(k.sasaran || '').trim() ? '' : 'text-center'}">
                  ${String(k.sasaran || '').trim() ? escapeHtml(k.sasaran) : '<span class="text-muted text-xs">&mdash;</span>'}
                </td>
                <td class="text-center">
                  <span class="badge badge-emerald">${k.tanggalList.length} Kali</span>
                  <div class="text-muted text-xs" style="margin-top:3px;">
                    ${k.tanggalList.length === 1
                      ? formatDateIndo(k.tanggalList[0], true)
                      : k.tanggalList.length > 1
                        ? `${formatDateIndo(k.tanggalList[0], true)} – ${formatDateIndo(k.tanggalList[k.tanggalList.length - 1], true)}`
                        : 'Belum diatur'
                    }
                  </div>
                </td>
                <td class="text-center">
                  <span class="badge badge-slate">${k.itemCount} Rincian</span>
                </td>
                <td class="text-right font-mono font-bold" style="color:${k.anggaran > 0 ? 'var(--primary-700)' : 'var(--slate-400)'};">
                  ${formatRupiah(k.anggaran)}
                  ${k.pct > 0 ? `<div class="text-muted text-xs" style="font-weight:500;">${k.pct}% dari total</div>` : ''}
                </td>
                <td class="text-center">
                  <button type="button" class="btn btn-secondary btn-xs" data-jump-rab="${k.id}">
                    Kelola RAB
                  </button>
                </td>
              </tr>
            `).join('')}
          </tbody>
          <tfoot>
            <tr style="background:var(--slate-100); font-weight:800;">
              <td colspan="5" class="text-right">TOTAL KESELURUHAN ANGGARAN PROGRAM &amp; KEGIATAN</td>
              <td class="text-right font-mono" style="color:var(--primary-800); font-size:14.5px;">${formatRupiah(grandTotal)}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  `;

  container.querySelector('#dash-go-dppk')?.addEventListener('click', () => navigateToTab('dppk'));
  container.querySelector('#dash-go-kalender')?.addEventListener('click', () => navigateToTab('kalender'));
  container.querySelector('#dash-go-rab')?.addEventListener('click', () => navigateToTab('rab'));

  container.querySelectorAll('[data-jump-rab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const kegId = btn.getAttribute('data-jump-rab');
      navigateToTab('rab', { filterKegiatanId: kegId });
    });
  });
}

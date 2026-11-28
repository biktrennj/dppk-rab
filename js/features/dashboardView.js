/**
 * Fitur 1: Dashboard Ringkasan & Analisa Perencanaan (DPPK & RAB)
 * Menampilkan:
 * - 3 Kartu Shape KPI (Total Program, Total Kegiatan, Total Anggaran)
 * - Alur Kerja & Integrasi Otomatis DPPK <-> RAB <-> Kalender Kerja
 * - Tabel 1: Rekapitulasi Berdasarkan Satuan Kerja (Nama, Jml Kegiatan, Total Anggaran, % dari Total + Progress Bar)
 * - Tabel 2: Rekapitulasi Berdasarkan Sub Satuan Kerja (Nama, Jml Kegiatan, Total Anggaran, % dari Total + Progress Bar)
 * - Tabel 3: 10 Kegiatan dengan Anggaran Terbesar (Kegiatan, Satuan Kerja, Sub Satuan Kerja, Anggaran, % dari Total + Progress Bar)
 * - Tabel Rekapitulasi Anggaran Kegiatan & Jadwal Pelaksanaan
 */

import { store } from '../state/store.js?v=202726';
import { formatRupiah, formatNumber, formatDateIndo, escapeHtml } from '../utils/formatters.js?v=202726';

function renderPctWithProgressBar(pct, barColor = 'var(--primary-600)') {
  const safePct = Math.max(0, Math.min(100, Number(pct) || 0));
  const label = `${(Number(pct) || 0).toFixed(1)}%`;
  return `
    <div style="display:flex; align-items:center; gap:10px; min-width:135px;">
      <div style="flex:1; height:7px; background:var(--slate-200); border-radius:99px; overflow:hidden;">
        <div style="width:${safePct}%; height:100%; background:${barColor}; border-radius:99px; transition:width 0.3s ease;"></div>
      </div>
      <span class="font-mono font-bold text-xs" style="min-width:44px; text-align:right; color:var(--slate-700);">${label}</span>
    </div>
  `;
}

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

  // ==========================================================================
  // 1. REKAPITULASI BERDASARKAN SATUAN KERJA
  // ==========================================================================
  const satkerMap = new Map();
  for (const s of store.getSatkerList()) {
    satkerMap.set(s.nama, {
      nama: s.nama,
      kepengurusan: s.kepengurusan || store.getKepengurusanBySatker(s.nama),
      jmlKegiatan: 0,
      totalAnggaran: 0
    });
  }
  for (const k of kegiatanStats) {
    const key = k.satker || 'Lainnya';
    if (!satkerMap.has(key)) {
      satkerMap.set(key, {
        nama: key,
        kepengurusan: store.getKepengurusanBySatker(key),
        jmlKegiatan: 0,
        totalAnggaran: 0
      });
    }
    const entry = satkerMap.get(key);
    entry.jmlKegiatan += 1;
    entry.totalAnggaran += k.anggaran;
  }
  const satkerRecapList = [...satkerMap.values()]
    .map(item => ({
      ...item,
      pct: grandTotal > 0 ? (item.totalAnggaran / grandTotal) * 100 : 0
    }))
    .sort((a, b) => b.totalAnggaran - a.totalAnggaran || b.jmlKegiatan - a.jmlKegiatan);

  // ==========================================================================
  // 2. REKAPITULASI BERDASARKAN SUB SATUAN KERJA
  // ==========================================================================
  const subSatkerMap = new Map();
  for (const s of store.getSatkerList()) {
    for (const sub of (s.subSatkers || [])) {
      subSatkerMap.set(sub, {
        nama: sub,
        satker: s.nama,
        jmlKegiatan: 0,
        totalAnggaran: 0
      });
    }
  }
  for (const k of kegiatanStats) {
    const subKey = k.subSatker || 'Lainnya';
    if (!subSatkerMap.has(subKey)) {
      subSatkerMap.set(subKey, {
        nama: subKey,
        satker: k.satker || '-',
        jmlKegiatan: 0,
        totalAnggaran: 0
      });
    }
    const entry = subSatkerMap.get(subKey);
    entry.jmlKegiatan += 1;
    entry.totalAnggaran += k.anggaran;
  }
  const allSubSatkerRecap = [...subSatkerMap.values()]
    .map(item => ({
      ...item,
      pct: grandTotal > 0 ? (item.totalAnggaran / grandTotal) * 100 : 0
    }))
    .sort((a, b) => b.totalAnggaran - a.totalAnggaran || b.jmlKegiatan - a.jmlKegiatan);

  // Tampilkan Sub Satker yang memiliki kegiatan terlebih dahulu; jika belum ada kegiatan sama sekali, tampilkan semua
  const activeSubSatkerRecap = allSubSatkerRecap.filter(s => s.jmlKegiatan > 0 || s.totalAnggaran > 0);
  const subSatkerRecapList = activeSubSatkerRecap.length > 0 ? activeSubSatkerRecap : allSubSatkerRecap;

  // ==========================================================================
  // 3. 10 KEGIATAN DENGAN ANGGARAN TERBESAR
  // ==========================================================================
  const top10Kegiatan = [...kegiatanStats]
    .sort((a, b) => b.anggaran - a.anggaran || b.tanggalList.length - a.tanggalList.length)
    .slice(0, 10)
    .map(k => ({
      ...k,
      pctExact: grandTotal > 0 ? (k.anggaran / grandTotal) * 100 : 0
    }));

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

    <!-- GRID 2 TABEL REKAPITULASI: SATUAN KERJA & SUB SATUAN KERJA -->
    <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(480px, 1fr)); gap:20px; margin-bottom:20px;">
      <!-- 1. REKAPITULASI BERDASARKAN SATUAN KERJA -->
      <div class="surface-card" style="margin-bottom:0;">
        <div class="card-header">
          <div>
            <h3 class="card-title">1. Rekapitulasi Berdasarkan Satuan Kerja</h3>
            <p class="card-subtitle">Distribusi jumlah kegiatan dan proporsi anggaran per Satuan Kerja</p>
          </div>
          <span class="badge badge-indigo">${satkerRecapList.length} Satuan Kerja</span>
        </div>
        <div class="table-responsive" style="max-height:440px; overflow-y:auto;">
          <table class="data-table">
            <thead style="position:sticky; top:0; z-index:3;">
              <tr>
                <th>Nama</th>
                <th style="width:110px;" class="text-center">Jml Kegiatan</th>
                <th style="width:155px;" class="text-right">Total Anggaran</th>
                <th style="width:170px;">% dari Total</th>
              </tr>
            </thead>
            <tbody>
              ${satkerRecapList.map(row => `
                <tr>
                  <td>
                    <div class="font-bold" style="color:var(--slate-900);">${escapeHtml(row.nama)}</div>
                    ${row.kepengurusan ? `<span class="badge ${row.kepengurusan === 'Putra' ? 'badge-indigo' : 'badge-emerald'}" style="margin-top:3px; font-size:10px;">${escapeHtml(row.kepengurusan)}</span>` : ''}
                  </td>
                  <td class="text-center font-mono font-bold">${formatNumber(row.jmlKegiatan)}</td>
                  <td class="text-right font-mono font-bold" style="color:${row.totalAnggaran > 0 ? 'var(--primary-700)' : 'var(--slate-400)'};">
                    ${formatRupiah(row.totalAnggaran)}
                  </td>
                  <td>
                    ${renderPctWithProgressBar(row.pct, 'var(--primary-600)')}
                  </td>
                </tr>
              `).join('')}
            </tbody>
            <tfoot>
              <tr style="background:var(--slate-100); font-weight:800;">
                <td>TOTAL</td>
                <td class="text-center font-mono">${formatNumber(kegiatans.length)}</td>
                <td class="text-right font-mono" style="color:var(--primary-800);">${formatRupiah(grandTotal)}</td>
                <td>${renderPctWithProgressBar(grandTotal > 0 ? 100 : 0, 'var(--primary-700)')}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <!-- 2. REKAPITULASI BERDASARKAN SUB SATUAN KERJA -->
      <div class="surface-card" style="margin-bottom:0;">
        <div class="card-header">
          <div>
            <h3 class="card-title">2. Rekapitulasi Berdasarkan Sub Satuan Kerja</h3>
            <p class="card-subtitle">Distribusi jumlah kegiatan dan proporsi anggaran per Sub Satuan Kerja</p>
          </div>
          <span class="badge badge-emerald">${subSatkerRecapList.length} Sub Satker</span>
        </div>
        <div class="table-responsive" style="max-height:440px; overflow-y:auto;">
          <table class="data-table">
            <thead style="position:sticky; top:0; z-index:3;">
              <tr>
                <th>Nama</th>
                <th style="width:110px;" class="text-center">Jml Kegiatan</th>
                <th style="width:155px;" class="text-right">Total Anggaran</th>
                <th style="width:170px;">% dari Total</th>
              </tr>
            </thead>
            <tbody>
              ${subSatkerRecapList.map(row => `
                <tr>
                  <td>
                    <div class="font-bold" style="color:var(--slate-900);">${escapeHtml(row.nama)}</div>
                    <div class="text-xs text-muted" style="margin-top:2px;">${escapeHtml(row.satker)}</div>
                  </td>
                  <td class="text-center font-mono font-bold">${formatNumber(row.jmlKegiatan)}</td>
                  <td class="text-right font-mono font-bold" style="color:${row.totalAnggaran > 0 ? 'var(--primary-700)' : 'var(--slate-400)'};">
                    ${formatRupiah(row.totalAnggaran)}
                  </td>
                  <td>
                    ${renderPctWithProgressBar(row.pct, '#059669')}
                  </td>
                </tr>
              `).join('')}
            </tbody>
            <tfoot>
              <tr style="background:var(--slate-100); font-weight:800;">
                <td>TOTAL</td>
                <td class="text-center font-mono">${formatNumber(kegiatans.length)}</td>
                <td class="text-right font-mono" style="color:var(--primary-800);">${formatRupiah(grandTotal)}</td>
                <td>${renderPctWithProgressBar(grandTotal > 0 ? 100 : 0, '#059669')}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>

    <!-- 3. 10 KEGIATAN DENGAN ANGGARAN TERBESAR -->
    <div class="surface-card">
      <div class="card-header">
        <div>
          <h3 class="card-title">3. 10 Kegiatan dengan Anggaran Terbesar</h3>
          <p class="card-subtitle">Peringkat 10 kegiatan dengan alokasi anggaran tertinggi terhadap total anggaran keseluruhan</p>
        </div>
        <span class="badge badge-amber">Top ${top10Kegiatan.length} Kegiatan</span>
      </div>
      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:52px;" class="text-center">#</th>
              <th>Kegiatan</th>
              <th style="width:185px;">Satuan Kerja</th>
              <th style="width:230px;">Sub Satuan Kerja</th>
              <th style="width:165px;" class="text-right">Anggaran</th>
              <th style="width:190px;">% dari Total</th>
            </tr>
          </thead>
          <tbody>
            ${top10Kegiatan.length === 0 ? `
              <tr>
                <td colspan="6" class="text-center" style="padding:28px; color:var(--text-muted);">
                  Belum ada data kegiatan terdaftar.
                </td>
              </tr>
            ` : top10Kegiatan.map((k, idx) => `
              <tr>
                <td class="text-center font-mono font-bold">
                  <span class="badge ${idx < 3 ? 'badge-amber' : 'badge-slate'}">${idx + 1}</span>
                </td>
                <td>
                  <div class="font-bold" style="color:var(--slate-900);">${escapeHtml(k.nama)}</div>
                  <div class="text-xs text-muted" style="margin-top:2px;">${k.tanggalList.length} Waktu Pelaksanaan &bull; ${k.itemCount} Item RAB</div>
                </td>
                <td>${escapeHtml(k.satker)}</td>
                <td>${escapeHtml(k.subSatker)}</td>
                <td class="text-right font-mono font-bold" style="color:${k.anggaran > 0 ? 'var(--primary-700)' : 'var(--slate-400)'};">
                  ${formatRupiah(k.anggaran)}
                </td>
                <td>
                  ${renderPctWithProgressBar(k.pctExact, '#d97706')}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <!-- REKAPITULASI ANGGARAN SELURUH KEGIATAN & JADWAL -->
    <div class="surface-card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Rekapitulasi Anggaran Kegiatan &amp; Jadwal Pelaksanaan</h3>
          <p class="card-subtitle">Perbandingan alokasi anggaran dan frekuensi pelaksanaan seluruh kegiatan</p>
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
      navigateToTab('dppk', { detailKegiatanId: kegId });
    });
  });
}

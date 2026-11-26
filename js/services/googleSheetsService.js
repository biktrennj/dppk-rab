/**
 * Layanan Integrasi Google Sheets (2-Way Sync: Read & Write)
 * - Read publik via Google Visualization JSONP / CSV / Apps Script Web App
 * - Write multi-user via Google Apps Script Web App (POST)
 * - Export & Import Excel/CSV/JSON lokal
 */

import { store } from '../state/store.js?v=202709';
import { INITIAL_SEED_DATA } from '../config/constants.js?v=202709';
import { parseSheetDateStringToList, generateId } from '../utils/formatters.js?v=202709';

/**
 * Mengambil data dari Google Sheets:
 * 1. Jika GAS Web App URL sudah disetel, ambil dari endpoint GAS (mendukung full state + sheet).
 * 2. Jika belum disetel, ambil langsung dari Google Sheets publik via Google Visualization JSONP (tanpa CORS error!).
 */
export async function pullFromGoogleSheets() {
  const { gasWebAppUrl, spreadsheetId } = store.settings;

  store.settings.lastSyncStatus = 'syncing';
  store.saveSettings();

  try {
    if (gasWebAppUrl && gasWebAppUrl.trim().startsWith('https://script.google.com')) {
      const url = `${gasWebAppUrl.trim()}?action=getAll&t=${Date.now()}`;
      const res = await fetch(url, { method: 'GET', redirect: 'follow' });
      const json = await res.json();

      if (json.status !== 'ok') {
        throw new Error(json.message || 'Gagal membaca data dari Apps Script.');
      }

      if (json.data && Array.isArray(json.data.katalogRows) && json.data.katalogRows.length > 0) {
        store.setKatalogSheet(json.data.katalogRows);
      }

      if (json.data && json.data.masterData && json.data.masterData.programs) {
        if (Array.isArray(json.data.katalogRows) && json.data.katalogRows.length > 0) {
          json.data.masterData.master = json.data.masterData.master || {};
          json.data.masterData.master.katalogSheet = json.data.katalogRows;
        }
        store.replaceStateFromCloud(json.data.masterData);
        return { source: 'gas-full', message: 'Data DPPK, RAB & Katalog berhasil disinkronkan dari Google Sheets.' };
      }

      if (json.data) {
        const reconstructed = reconstructStateFromSheetRows(json.data.dppkRows || [], json.data.rabRows || []);
        store.replaceStateFromCloud(reconstructed);
        return { source: 'gas-rows', message: 'Data tabel DPPK & RAB berhasil dimuat dari Google Sheets.' };
      }
    }

    // Fallback: Baca langsung dari Google Spreadsheet publik menggunakan JSONP Visualization API
    if (!spreadsheetId) {
      throw new Error('ID Google Spreadsheet belum diatur.');
    }

    const [dppkTable, rabTable] = await Promise.all([
      fetchPublicSheetGviz(spreadsheetId, 'DPPK'),
      fetchPublicSheetGviz(spreadsheetId, 'RAB')
    ]);

    const dppkRows = parseGvizDppk(dppkTable);
    const rabRows = parseGvizRab(rabTable);
    const reconstructed = reconstructStateFromSheetRows(dppkRows, rabRows);

    store.replaceStateFromCloud(reconstructed);
    return {
      source: 'public-sheet',
      message: `Berhasil menarik ${reconstructed.programs.length} Program, ${reconstructed.kegiatans.length} Kegiatan, dan ${reconstructed.rabItems.length} Item RAB langsung dari Google Sheets!`
    };
  } catch (err) {
    store.settings.lastSyncStatus = 'error';
    store.saveSettings();
    throw err;
  }
}

/**
 * Menyimpan seluruh perubahan DPPK & RAB dari website ke Google Sheets (Multi-User Write)
 */
export async function pushToGoogleSheets() {
  const { gasWebAppUrl } = store.settings;
  if (!gasWebAppUrl || !gasWebAppUrl.trim().startsWith('https://script.google.com')) {
    throw new Error('URL Web App Google Apps Script belum dipasang. Buka menu "Koneksi Sheet" untuk menyalin script 1-klik.');
  }

  store.settings.lastSyncStatus = 'syncing';
  store.saveSettings();

  try {
    const payload = {
      action: 'saveAll',
      data: store.buildSheetExportPayload()
    };

    // Gunakan Content-Type text/plain;charset=utf-8 agar tidak terkena blokir CORS preflight (OPTIONS) oleh Google Apps Script
    const response = await fetch(gasWebAppUrl.trim(), {
      method: 'POST',
      redirect: 'follow',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify(payload)
    });

    const result = await response.json();
    if (result.status !== 'ok') {
      throw new Error(result.message || 'Gagal menyimpan ke Google Sheets');
    }

    store.settings.lastSyncAt = result.updatedAt || new Date().toISOString();
    store.settings.lastSyncStatus = 'synced';
    store.saveSettings();

    return result;
  } catch (err) {
    store.settings.lastSyncStatus = 'error';
    store.saveSettings();
    throw err;
  }
}

/**
 * Membaca sheet publik Google Spreadsheet via JSONP tanpa terkendala CORS di GitHub Pages
 */
function fetchPublicSheetGviz(spreadsheetId, sheetName) {
  return new Promise((resolve, reject) => {
    const callbackName = `__gviz_cb_${sheetName}_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const script = document.createElement('script');
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error(`Timeout saat menghubungi Google Sheet "${sheetName}". Pastikan akses sheet adalah "Anyone with the link".`));
    }, 12000);

    function cleanup() {
      clearTimeout(timeout);
      delete window[callbackName];
      if (script.parentNode) script.parentNode.removeChild(script);
    }

    window[callbackName] = (response) => {
      cleanup();
      if (!response || response.status === 'error') {
        reject(new Error(`Gagal memuat sheet "${sheetName}" dari Google Spreadsheet.`));
      } else {
        resolve(response.table);
      }
    };

    script.onerror = () => {
      cleanup();
      reject(new Error(`Gagal memuat koneksi ke Google Spreadsheet (${sheetName}).`));
    };

    script.src = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?tqx=responseHandler:${callbackName}&sheet=${encodeURIComponent(sheetName)}`;
    document.body.appendChild(script);
  });
}

function getCellVal(cell) {
  if (!cell) return '';
  if (cell.f !== undefined && cell.f !== null) return String(cell.f).trim();
  if (cell.v !== undefined && cell.v !== null) return String(cell.v).trim();
  return '';
}

function getCellNum(cell) {
  if (!cell) return 0;
  if (typeof cell.v === 'number') return cell.v;
  const raw = String(cell.v || cell.f || '').replace(/[^0-9,-]/g, '').replace(',', '.');
  return parseFloat(raw) || 0;
}

function parseGvizDppk(table) {
  if (!table || !Array.isArray(table.rows)) return [];
  const rows = [];
  for (const r of table.rows) {
    const c = r.c || [];
    const no = getCellVal(c[0]);
    const satker = getCellVal(c[1]);
    const subSatker = getCellVal(c[2]);
    const program = getCellVal(c[3]);
    const kegiatan = getCellVal(c[4]);
    const indikator = getCellVal(c[5]);
    const sasaran = getCellVal(c[6]);
    const waktu = getCellVal(c[7]);
    const anggaran = getCellNum(c[8]);

    // Skip baris header jika terbaca
    if (satker.toUpperCase() === 'SATUAN KERJA' || program.toUpperCase() === 'PROGRAM') continue;
    if (!satker && !program && !kegiatan) continue;

    rows.push({ no, satker, subSatker, program, kegiatan, indikator, sasaran, waktu, anggaran });
  }
  return rows;
}

function parseGvizRab(table) {
  if (!table || !Array.isArray(table.rows)) return [];
  const rows = [];
  for (const r of table.rows) {
    const c = r.c || [];
    const no = getCellVal(c[0]);
    const satker = getCellVal(c[1]);
    const subSatker = getCellVal(c[2]);
    const program = getCellVal(c[3]);
    const kegiatan = getCellVal(c[4]);
    const tanggal = getCellVal(c[5]);
    const itemBelanja = getCellVal(c[6]);
    const kuantitasJml = getCellNum(c[7]);
    const kuantitasKet = getCellVal(c[8]);
    const frekuensiJml = getCellNum(c[9]);
    const frekuensiKet = getCellVal(c[10]);
    const volume = getCellNum(c[11]);
    const hargaSatuan = getCellNum(c[12]);
    const jumlah = getCellNum(c[13]);

    if (satker.toUpperCase() === 'SATUAN KERJA' || kuantitasKet.toUpperCase() === 'KET') continue;
    if (!kegiatan && !itemBelanja) continue;

    rows.push({
      no, satker, subSatker, program, kegiatan, tanggal, itemBelanja,
      kuantitasJml, kuantitasKet, frekuensiJml, frekuensiKet, volume, hargaSatuan, jumlah
    });
  }
  return rows;
}

/**
 * Merekonstruksi struktur relasional (Program -> Kegiatan -> RAB) dari baris-baris datar Google Sheet
 */
export function reconstructStateFromSheetRows(dppkRows, rabRows) {
  const baseMaster = JSON.parse(JSON.stringify(INITIAL_SEED_DATA.master));
  const programs = [];
  const kegiatans = [];
  const rabItems = [];

  let currentProgram = null;

  for (const row of dppkRows) {
    // Jika baris ini memiliki kolom PROGRAM terisi dan KEGIATAN kosong -> baris Program
    if (row.program && !row.kegiatan) {
      const codeMatch = row.program.match(/^(\d+)/);
      const kode = codeMatch ? codeMatch[1] : String(programs.length + 1);
      currentProgram = {
        id: generateId('prog'),
        kode,
        satker: row.satker || 'Bidang I Putra',
        subSatker: row.subSatker || 'Kasi. Pengajian dan Kegiatan Belajar',
        nama: row.program.trim()
      };
      programs.push(currentProgram);
      continue;
    }

    // Jika baris Kegiatan
    if (row.kegiatan) {
      if (!currentProgram) {
        currentProgram = {
          id: generateId('prog'),
          kode: '1',
          satker: row.satker || 'Bidang I Putra',
          subSatker: row.subSatker || 'Kasi. Pengajian dan Kegiatan Belajar',
          nama: row.program || '1. Program Utama'
        };
        programs.push(currentProgram);
      }

      if (row.satker && !currentProgram.satker) currentProgram.satker = row.satker;
      if (row.subSatker && !currentProgram.subSatker) currentProgram.subSatker = row.subSatker;

      const kegName = row.kegiatan.trim();
      const codeMatch = kegName.match(/^(\d+\.\d+)/);
      const kode = codeMatch ? codeMatch[1] : `${currentProgram.kode}.${kegiatans.length + 1}`;
      const tanggalList = parseSheetDateStringToList(row.waktu);

      // Pastikan satker & subSatker terdaftar di Master
      ensureSatkerInMaster(baseMaster, row.satker, row.subSatker);

      kegiatans.push({
        id: generateId('keg'),
        programId: currentProgram.id,
        kode,
        satker: row.satker || currentProgram.satker,
        subSatker: row.subSatker || currentProgram.subSatker,
        nama: kegName,
        indikator: row.indikator || '',
        sasaran: row.sasaran || '',
        tanggalList
      });
    }
  }

  for (const r of rabRows) {
    const cleanKegName = (r.kegiatan || '').replace(/\s+/g, ' ').trim().toLowerCase();
    let matchedKeg = kegiatans.find(
      k => k.nama.replace(/\s+/g, ' ').trim().toLowerCase() === cleanKegName
    );

    if (!matchedKeg && cleanKegName) {
      const codePrefix = cleanKegName.match(/^(\d+\.\d+)/);
      if (codePrefix) {
        matchedKeg = kegiatans.find(k => k.kode === codePrefix[1]);
      }
    }

    if (!matchedKeg && kegiatans.length > 0) {
      matchedKeg = kegiatans[0];
    }

    if (matchedKeg) {
      const kegDates = matchedKeg.tanggalList || [];
      const parsedRabDates = parseSheetDateStringToList(r.tanggal);
      const isAllDates = Number(r.frekuensiJml) === kegDates.length && kegDates.length > 1;

      rabItems.push({
        id: generateId('rab'),
        kegiatanId: matchedKeg.id,
        waktuMode: isAllDates ? 'all' : (parsedRabDates.length === 1 ? 'single' : 'all'),
        selectedDates: isAllDates ? [...kegDates] : (parsedRabDates.length > 0 ? parsedRabDates : [...kegDates]),
        tanggalLabel: r.tanggal || (isAllDates ? `Semua Waktu Pelaksanaan (${kegDates.length} Tanggal)` : ''),
        itemBelanja: r.itemBelanja || 'Item Belanja',
        kuantitasJml: Number(r.kuantitasJml) || 0,
        kuantitasKet: r.kuantitasKet || 'Orang',
        frekuensiJml: Number(r.frekuensiJml) || 1,
        frekuensiKet: r.frekuensiKet || 'Kali',
        hargaSatuan: Number(r.hargaSatuan) || 0
      });
    }
  }

  return {
    master: baseMaster,
    programs,
    kegiatans,
    rabItems
  };
}

function ensureSatkerInMaster(master, satkerNama, subSatkerNama) {
  if (!satkerNama) return;
  let satker = master.satkerList.find(s => s.nama.toLowerCase() === satkerNama.toLowerCase());
  if (!satker) {
    satker = { id: generateId('satker'), nama: satkerNama, subSatkers: [] };
    master.satkerList.push(satker);
  }
  if (subSatkerNama && !satker.subSatkers.includes(subSatkerNama)) {
    satker.subSatkers.push(subSatkerNama);
  }
}

/**
 * Export DPPK atau RAB ke file CSV yang dapat dibuka di Microsoft Excel / Google Sheets
 */
export function downloadCsvFile(filename, headers, rows) {
  const escapeCsv = (val) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes(';')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const csvLines = [
    headers.map(escapeCsv).join(','),
    ...rows.map(row => row.map(escapeCsv).join(','))
  ];

  // Tambahkan UTF-8 BOM agar Excel langsung mengenali karakter khusus seperti ≥
  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

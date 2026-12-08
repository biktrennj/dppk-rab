/**
 * Layanan Integrasi Google Sheets (2-Way Sync: Read & Write)
 * - Read publik via Google Visualization JSONP / CSV / Apps Script Web App
 * - Write multi-user via Google Apps Script Web App (POST)
 * - Export & Import Excel/CSV/JSON lokal
 *
 * Catatan Penting Sinkronisasi 2 Arah:
 * Saat menarik data (pullFromGoogleSheets), baris nyata pada sheet `DPPK` dan `RAB`
 * selalu dijadikan sumber utama (Source of Truth) agar setiap perubahan/editan manual
 * langsung di Google Spreadsheet terbaca 100% ke dalam aplikasi.
 */

import { store } from '../state/store.js?v=202731';
import { INITIAL_SEED_DATA } from '../config/constants.js?v=202731';
import { parseSheetDateStringToList, generateId } from '../utils/formatters.js?v=202731';

/**
 * Mengambil state terbaru dari Google Sheets (tanpa langsung menimpa store)
 * agar dapat digunakan baik oleh `pullFromGoogleSheets()` maupun tahap `Pull-Before-Push Smart Merge` di `pushToGoogleSheets()`.
 */
async function fetchCloudStateSnapshot() {
  const { gasWebAppUrl, spreadsheetId } = store.settings;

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

    if (json.data) {
      const dppkRows = Array.isArray(json.data.dppkRows) ? json.data.dppkRows : [];
      const rabRows = Array.isArray(json.data.rabRows) ? json.data.rabRows : [];
      const cloudMasterData = json.data.masterData || null;

      if (dppkRows.length > 0 || rabRows.length > 0) {
        const reconstructed = reconstructStateFromSheetRows(dppkRows, rabRows, cloudMasterData);
        if (Array.isArray(json.data.katalogRows) && json.data.katalogRows.length > 0) {
          reconstructed.master.katalogSheet = json.data.katalogRows;
        }
        return {
          cloudState: reconstructed,
          source: 'gas-sheet-rows',
          message: `Berhasil menarik ${reconstructed.programs.length} Program, ${reconstructed.kegiatans.length} Kegiatan, dan ${reconstructed.rabItems.length} Item RAB dari Google Sheets!`
        };
      }

      if (cloudMasterData && Array.isArray(cloudMasterData.programs)) {
        if (Array.isArray(json.data.katalogRows) && json.data.katalogRows.length > 0) {
          cloudMasterData.master = cloudMasterData.master || {};
          cloudMasterData.master.katalogSheet = json.data.katalogRows;
        }
        return {
          cloudState: cloudMasterData,
          source: 'gas-master-fallback',
          message: 'Data DPPK & RAB berhasil dipulihkan dari sheet MASTER Google Sheets.'
        };
      }

      const emptyState = reconstructStateFromSheetRows([], [], cloudMasterData);
      return {
        cloudState: emptyState,
        source: 'gas-empty',
        message: 'Google Sheet terhubung (belum ada baris di sheet DPPK & RAB).'
      };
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
  const reconstructed = reconstructStateFromSheetRows(dppkRows, rabRows, null);

  return {
    cloudState: reconstructed,
    source: 'public-sheet',
    message: `Berhasil menarik ${reconstructed.programs.length} Program, ${reconstructed.kegiatans.length} Kegiatan, dan ${reconstructed.rabItems.length} Item RAB langsung dari Google Sheets!`
  };
}

/**
 * Mengambil data dari Google Sheets dan menggabungkannya dengan perubahan lokal yang belum tersinkron (jika ada)
 */
export async function pullFromGoogleSheets({ clearDirty = false } = {}) {
  store.settings.lastSyncStatus = 'syncing';
  store.saveSettings();

  try {
    const snap = await fetchCloudStateSnapshot();
    store.replaceStateFromCloud(snap.cloudState, { clearDirty });
    return {
      source: snap.source,
      message: snap.message
    };
  } catch (err) {
    store.settings.lastSyncStatus = 'error';
    store.saveSettings();
    throw err;
  }
}

let isPushInFlight = false;
let hasPendingPushAfterFlight = false;
let autoPushTimer = null;

/**
 * Menjadwalkan penyimpanan otomatis (Auto-Sync Debounced Queue) ke Google Sheets
 * setiap kali ada perubahan pada DPPK, RAB, Users, maupun Katalog.
 * - Menggunakan jeda debounce (900ms) agar perubahan beruntun digabung dalam 1 kali kirim.
 * - Menggunakan antrean Single-Flight agar tidak pernah bentrok di LockService Google Apps Script.
 */
export function scheduleAutoPushToGoogleSheets(delayMs = 900, onComplete) {
  const { gasWebAppUrl } = store.settings;
  if (!gasWebAppUrl || !gasWebAppUrl.trim().startsWith('https://script.google.com')) return;
  if (store.isLoggedIn() && !store.isAdmin()) return;

  if (autoPushTimer) {
    clearTimeout(autoPushTimer);
  }

  autoPushTimer = setTimeout(async () => {
    autoPushTimer = null;
    if (store.settings.lastSyncStatus !== 'unsynced' && !hasPendingPushAfterFlight) return;
    try {
      const res = await pushToGoogleSheets();
      if (typeof onComplete === 'function') onComplete(null, res);
    } catch (err) {
      if (typeof onComplete === 'function') onComplete(err, null);
    }
  }, delayMs);
}

/**
 * Menyimpan seluruh perubahan DPPK & RAB dari website ke Google Sheets (Multi-User Write)
 * Dilengkapi Single-Flight Queue: jika ada perubahan baru saat proses simpan sedang berjalan,
 * otomatis melakukan 1 kali simpan susulan begitu proses pertama selesai.
 */
export async function pushToGoogleSheets() {
  const { gasWebAppUrl } = store.settings;
  if (!gasWebAppUrl || !gasWebAppUrl.trim().startsWith('https://script.google.com')) {
    throw new Error('URL Web App Google Apps Script belum dipasang. Buka menu "Pengaturan" untuk menyalin script 1-klik.');
  }

  if (autoPushTimer) {
    clearTimeout(autoPushTimer);
    autoPushTimer = null;
  }

  if (isPushInFlight) {
    hasPendingPushAfterFlight = true;
    return { status: 'queued', message: 'Perubahan masuk antrean simpan otomatis...' };
  }

  isPushInFlight = true;
  store.settings.lastSyncStatus = 'syncing';
  store.saveSettings();

  try {
    let lastResult = null;
    do {
      hasPendingPushAfterFlight = false;

      // TAHAP 1: PULL-BEFORE-PUSH & SMART DIFF MERGE
      // Sebelum mengirim ke Google Sheets, tarik dulu snapshot terbaru dari Google Sheets lalu
      // gabungkan perubahan spesifik user ini (`dirtyTracker`) di atas data Cloud terbaru!
      // Ini memastikan editan User 1 tidak pernah tertimpa oleh User 2.
      let blockedByDeadline = false;
      try {
        const snap = await fetchCloudStateSnapshot();
        const mergeOutcome = store.mergeCloudStateWithLocalDirty(snap.cloudState);
        store.state = mergeOutcome.mergedState;
        blockedByDeadline = mergeOutcome.blockedByDeadline;
        store.saveState(false);
      } catch (prePullErr) {
        console.warn('Pre-push cloud fetch gagal, melanjutkan dengan state lokal:', prePullErr);
      }

      if (blockedByDeadline && !store.hasAnyDirtyChanges()) {
        store.settings.lastSyncStatus = 'synced';
        store.saveSettings();
        throw new Error(store.getInputDeadlineStatus().label);
      }

      // TAHAP 2: KIRIM HASIL MERGE KE GOOGLE SHEETS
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
      lastResult = result;

      // Bersihkan dirtyTracker jika tidak ada perubahan baru yang masuk selama proses fetch berlangsung
      if (!hasPendingPushAfterFlight) {
        store.clearDirtyTracker();
      }
    } while (hasPendingPushAfterFlight);

    store.settings.lastSyncAt = (lastResult && lastResult.updatedAt) || new Date().toISOString();
    store.settings.lastSyncStatus = 'synced';
    store.saveSettings();

    return lastResult;
  } catch (err) {
    store.settings.lastSyncStatus = 'error';
    store.saveSettings();
    throw err;
  } finally {
    isPushInFlight = false;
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
    if (satker.toUpperCase() === 'SATUAN KERJA' || program.toUpperCase() === 'PROGRAM' || kegiatan.toUpperCase() === 'KEGIATAN') continue;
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

    if (
      satker.toUpperCase() === 'SATUAN KERJA' ||
      kuantitasKet.toUpperCase() === 'KET' ||
      String(c[7]?.v || '').toUpperCase() === 'JML'
    ) continue;
    if (!kegiatan && !itemBelanja) continue;

    rows.push({
      no, satker, subSatker, program, kegiatan, tanggal, itemBelanja,
      kuantitasJml, kuantitasKet, frekuensiJml, frekuensiKet, volume, hargaSatuan, jumlah
    });
  }
  return rows;
}

function normalizeText(str) {
  return String(str || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function buildDeterministicId(prefix, rawKey, usedSet) {
  const slug = String(rawKey || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72) || 'item';
  let candidate = `${prefix}-${slug}`;
  let seq = 2;
  while (usedSet && usedSet.has(candidate)) {
    candidate = `${prefix}-${slug}-${seq++}`;
  }
  if (usedSet) usedSet.add(candidate);
  return candidate;
}

/**
 * Merekonstruksi struktur relasional (Program -> Kegiatan -> RAB) langsung dari baris-baris
 * Google Sheet `DPPK` dan `RAB`, sambil mempertahankan data Users & Katalog dari `cloudMasterData`.
 */
export function reconstructStateFromSheetRows(dppkRows = [], rabRows = [], cloudMasterData = null) {
  const baseMaster = JSON.parse(JSON.stringify(INITIAL_SEED_DATA.master));

  // Pertahankan daftar Satker, Users, Batas Waktu Input, Katalog Custom Ops & metadata dari sheet MASTER jika tersedia
  if (cloudMasterData && cloudMasterData.master) {
    if (Array.isArray(cloudMasterData.master.satkerList) && cloudMasterData.master.satkerList.length > 0) {
      baseMaster.satkerList = cloudMasterData.master.satkerList;
      baseMaster.satkerUpdatedAt = Number(cloudMasterData.master.satkerUpdatedAt) || 0;
    }
    if (Array.isArray(cloudMasterData.master.users) && cloudMasterData.master.users.length > 0) {
      baseMaster.users = cloudMasterData.master.users;
      baseMaster.usersUpdatedAt = cloudMasterData.master.usersUpdatedAt || 0;
    }
    if (cloudMasterData.master.inputDeadline) {
      baseMaster.inputDeadline = cloudMasterData.master.inputDeadline;
    }
    if (cloudMasterData.master.katalogCustomOps) {
      baseMaster.katalogCustomOps = cloudMasterData.master.katalogCustomOps;
    }
    if (Array.isArray(cloudMasterData.master.katalogSheet) && cloudMasterData.master.katalogSheet.length > 0) {
      baseMaster.katalogSheet = cloudMasterData.master.katalogSheet;
    }
  }

  const katalogList = store.getKatalogList();
  const katalogMapByName = new Map();
  for (const kat of katalogList) {
    if (kat && kat.nama) {
      katalogMapByName.set(normalizeText(kat.nama), kat);
    }
  }

  const programs = [];
  const kegiatans = [];
  const rabItems = [];
  const usedProgIds = new Set();
  const usedKegIds = new Set();
  const usedRabIds = new Set();

  function findOrCreateProgram(rawProgText) {
    const cleanText = String(rawProgText || '').trim();
    if (!cleanText) return null;

    const normTarget = normalizeText(cleanText);
    // Cek kecocokan nama program secara penuh
    let existing = programs.find(p => normalizeText(p.nama) === normTarget);
    if (existing) return existing;

    // Cek kecocokan tanpa nomor awalan (misal "1. Fasilitasi..." vs "Fasilitasi...")
    const cleanWithoutCode = cleanText.replace(/^(\d+)\.?\s*/, '').trim();
    const normWithoutCode = normalizeText(cleanWithoutCode);
    if (normWithoutCode) {
      existing = programs.find(p => normalizeText(p.nama.replace(/^(\d+)\.?\s*/, '')) === normWithoutCode);
      if (existing) return existing;
    }

    const codeMatch = cleanText.match(/^(\d+)/);
    const kode = codeMatch ? codeMatch[1] : String(programs.length + 1);
    const formattedNama = /^\d+\./.test(cleanText)
      ? cleanText
      : `${kode}. ${cleanWithoutCode || cleanText}`;

    const newProg = {
      id: buildDeterministicId('prog', `${kode}-${formattedNama}`, usedProgIds),
      kode,
      nama: formattedNama
    };
    programs.push(newProg);
    return newProg;
  }

  let currentProgram = null;

  // ==========================================================================
  // 1. PARSE BARIS SHEET DPPK (MENDUKUNG BARIS PROGRAM TERPISAH MAUPUN GABUNG)
  // ==========================================================================
  for (const row of dppkRows) {
    const rawProg = String(row.program || '').trim();
    const rawKeg = String(row.kegiatan || '').trim();
    const rawSatker = String(row.satker || '').trim();
    const rawSubSatker = String(row.subSatker || '').trim();

    if (
      rawSatker.toUpperCase() === 'SATUAN KERJA' ||
      rawProg.toUpperCase() === 'PROGRAM' ||
      rawKeg.toUpperCase() === 'KEGIATAN'
    ) {
      continue;
    }

    // A. Jika baris ini adalah Baris Header Program (Kolom PROGRAM terisi, Kolom KEGIATAN kosong)
    if (rawProg && !rawKeg) {
      currentProgram = findOrCreateProgram(rawProg);
      continue;
    }

    // B. Jika baris ini memiliki Kolom KEGIATAN terisi
    if (rawKeg) {
      // Jika pada baris kegiatan ini kolom PROGRAM juga ikut diisi oleh user di Google Sheet:
      if (rawProg) {
        currentProgram = findOrCreateProgram(rawProg);
      }

      // Jika belum ada currentProgram, coba deteksi dari kode awalan kegiatan (misal "2.1. ..." -> Program "2")
      if (!currentProgram) {
        const prefixMatch = rawKeg.match(/^(\d+)\.(\d+)/);
        if (prefixMatch) {
          const progCode = prefixMatch[1];
          currentProgram = programs.find(p => String(p.kode) === progCode) ||
            findOrCreateProgram(`${progCode}. Program ${progCode}`);
        } else {
          currentProgram = findOrCreateProgram('1. Program Utama');
        }
      }

      // Tentukan kode kegiatan (misal "1.1")
      const codeMatch = rawKeg.match(/^(\d+\.\d+)/) || String(row.no || '').trim().match(/^(\d+\.\d+)/);
      const siblingCount = kegiatans.filter(k => k.programId === currentProgram.id).length;
      const kode = codeMatch ? codeMatch[1] : `${currentProgram.kode}.${siblingCount + 1}`;

      const cleanKegWithoutCode = rawKeg.replace(new RegExp(`^${kode.replace('.', '\\.')}\\.?\\s*`), '').trim();
      const formattedKegNama = `${kode}. ${cleanKegWithoutCode || rawKeg}`;
      const tanggalList = parseSheetDateStringToList(row.waktu);

      kegiatans.push({
        id: buildDeterministicId('keg', `${kode}-${rawSatker}-${rawSubSatker}-${formattedKegNama}`, usedKegIds),
        programId: currentProgram.id,
        kode,
        satker: rawSatker,
        subSatker: rawSubSatker,
        nama: formattedKegNama,
        indikator: String(row.indikator || '').trim(),
        sasaran: String(row.sasaran || '').trim(),
        tanggalList
      });
    }
  }

  // Helper untuk mencocokkan Kegiatan dari baris RAB secara akurat (memperhatikan Satker & Sub Satker)
  function findMatchingKegiatanForRabRow(r) {
    const rSatker = normalizeText(r.satker);
    const rSubSatker = normalizeText(r.subSatker);
    const rKegName = normalizeText(r.kegiatan);
    const rKegWithoutCode = normalizeText(String(r.kegiatan || '').replace(/^\d+\.\d+\.?\s*/, ''));
    const codePrefixMatch = String(r.kegiatan || '').trim().match(/^(\d+\.\d+)/);
    const rKode = codePrefixMatch ? codePrefixMatch[1] : '';

    const isNameOrCodeMatch = (k) => {
      const kName = normalizeText(k.nama);
      const kWithoutCode = normalizeText(String(k.nama || '').replace(/^\d+\.\d+\.?\s*/, ''));
      if (rKegName && kName === rKegName) return true;
      if (rKegWithoutCode && kWithoutCode === rKegWithoutCode) return true;
      if (rKode && k.kode === rKode) return true;
      return false;
    };

    // Prioritas 1: Cocok Satker + Sub Satker + Nama/Kode Kegiatan
    let found = kegiatans.find(k =>
      (!rSatker || normalizeText(k.satker) === rSatker) &&
      (!rSubSatker || normalizeText(k.subSatker) === rSubSatker) &&
      isNameOrCodeMatch(k)
    );
    if (found) return found;

    // Prioritas 2: Cocok Sub Satker + Nama/Kode Kegiatan
    if (rSubSatker) {
      found = kegiatans.find(k => normalizeText(k.subSatker) === rSubSatker && isNameOrCodeMatch(k));
      if (found) return found;
    }

    // Prioritas 3: Cocok Satker + Nama/Kode Kegiatan
    if (rSatker) {
      found = kegiatans.find(k => normalizeText(k.satker) === rSatker && isNameOrCodeMatch(k));
      if (found) return found;
    }

    // Prioritas 4: Cocok Nama Kegiatan persis (tanpa syarat Satker jika Satker di RAB kosong)
    if (rKegName) {
      found = kegiatans.find(k => normalizeText(k.nama) === rKegName || (rKegWithoutCode && normalizeText(k.nama.replace(/^\d+\.\d+\.?\s*/, '')) === rKegWithoutCode));
      if (found) return found;
    }

    // Prioritas 5: Cocok Kode Kegiatan saja
    if (rKode) {
      found = kegiatans.find(k => k.kode === rKode);
      if (found) return found;
    }

    // Prioritas 6: Jika di Sheet RAB ada nama kegiatan baru yang belum ditulis di Sheet DPPK,
    // buatkan Kegiatan baru secara otomatis agar tidak salah masuk ke kegiatan pertama!
    if (String(r.kegiatan || '').trim()) {
      const progForRab = findOrCreateProgram(r.program || '1. Program Utama');
      const siblingCount = kegiatans.filter(k => k.programId === progForRab.id).length;
      const newKode = rKode || `${progForRab.kode}.${siblingCount + 1}`;
      const cleanName = String(r.kegiatan).trim().replace(new RegExp(`^${newKode.replace('.', '\\.')}\\.?\\s*`), '').trim();
      const formattedNewKegNama = `${newKode}. ${cleanName || r.kegiatan}`;
      const newKeg = {
        id: buildDeterministicId('keg', `${newKode}-${r.satker || ''}-${r.subSatker || ''}-${formattedNewKegNama}`, usedKegIds),
        programId: progForRab.id,
        kode: newKode,
        satker: String(r.satker || '').trim(),
        subSatker: String(r.subSatker || '').trim(),
        nama: formattedNewKegNama,
        indikator: '',
        sasaran: '',
        tanggalList: parseSheetDateStringToList(r.tanggal)
      };
      kegiatans.push(newKeg);
      return newKeg;
    }

    return kegiatans[0] || null;
  }

  // ==========================================================================
  // 2. PARSE BARIS SHEET RAB & SINKRONKAN TANGGAL SERTA DATE ALLOCATIONS
  // ==========================================================================
  for (const r of rabRows) {
    const rawItemName = String(r.itemBelanja || '').trim();
    const rawKegName = String(r.kegiatan || '').trim();
    if (!rawItemName && !rawKegName) continue;

    const matchedKeg = findMatchingKegiatanForRabRow(r);
    if (!matchedKeg) continue;

    const parsedRabDates = parseSheetDateStringToList(r.tanggal);

    // Jika di Sheet RAB terdapat tanggal pelaksanaan yang belum ada di tanggalList Kegiatan DPPK,
    // gabungkan otomatis agar jadwal Kegiatan di DPPK, RAB, dan Kalender Kerja 100% sinkron!
    if (parsedRabDates.length > 0) {
      matchedKeg.tanggalList = [...new Set([...(matchedKeg.tanggalList || []), ...parsedRabDates])].sort();
    } else if (!Array.isArray(matchedKeg.tanggalList) || matchedKeg.tanggalList.length === 0) {
      matchedKeg.tanggalList = ['2027-01-10'];
    }

    const kegDates = matchedKeg.tanggalList;
    const activeDatesForRow = parsedRabDates.length > 0 ? parsedRabDates : [...kegDates];

    const rawQty = Number(r.kuantitasJml) || 1;
    const rawFreq = Number(r.frekuensiJml) || activeDatesForRow.length || 1;
    const rawVol = Number(r.volume) || (rawQty * rawFreq);
    const hargaSatuan = Number(r.hargaSatuan) || 0;
    const kuantitasKet = String(r.kuantitasKet || 'Orang').trim() || 'Orang';
    const frekuensiKet = String(r.frekuensiKet || 'Kali').trim() || 'Kali';

    // Deteksi jenis belanja (Barang / Jasa) dari Katalog 3.412 item
    const matchedKatalog = katalogMapByName.get(normalizeText(rawItemName));
    const jenisBelanja = matchedKatalog && matchedKatalog.jenis ? matchedKatalog.jenis : 'Barang';

    // Hitung alokasi kuantitas per tanggal aktif pada baris ini
    // Jika kuantitas seragam (Volume == Qty * Jumlah Tanggal Aktif), setiap tanggal aktif mendapat qty = rawQty.
    // Jika baris ini merupakan rekap non-seragam (Frekuensi = 1 tapi Tanggal Aktif > 1), bagi rata atau gunakan rincian dari cloudMasterData jika cocok.
    const perDateQtyMap = new Map();
    if (activeDatesForRow.length > 1 && rawFreq === 1 && rawVol === rawQty && rawQty >= activeDatesForRow.length) {
      const baseQty = Math.floor(rawQty / activeDatesForRow.length);
      let remainder = rawQty - (baseQty * activeDatesForRow.length);
      for (const d of activeDatesForRow) {
        perDateQtyMap.set(d, baseQty + (remainder > 0 ? 1 : 0));
        if (remainder > 0) remainder--;
      }
    } else {
      for (const d of activeDatesForRow) {
        perDateQtyMap.set(d, rawQty);
      }
    }

    // Cek apakah baris ini adalah kelanjutan tanggal dari item RAB yang sama pada kegiatan yang sama
    // (Misalnya jika user menulis beberapa baris terpisah per tanggal di Sheet RAB untuk item belanja yang sama)
    const existingSameItem = rabItems.find(it =>
      it.kegiatanId === matchedKeg.id &&
      normalizeText(it.itemBelanja) === normalizeText(rawItemName) &&
      Number(it.hargaSatuan) === hargaSatuan &&
      normalizeText(it.kuantitasKet) === normalizeText(kuantitasKet) &&
      activeDatesForRow.every(d => {
        const alloc = (it.dateAllocations || []).find(a => a.date === d);
        return !alloc || !alloc.enabled;
      })
    );

    if (existingSameItem) {
      // Gabungkan alokasi tanggal baru ke dalam item RAB yang sudah ada
      const allocMap = new Map((existingSameItem.dateAllocations || []).map(a => [a.date, a]));
      for (const d of kegDates) {
        if (perDateQtyMap.has(d)) {
          allocMap.set(d, {
            date: d,
            enabled: true,
            qty: perDateQtyMap.get(d)
          });
        } else if (!allocMap.has(d)) {
          allocMap.set(d, {
            date: d,
            enabled: false,
            qty: rawQty
          });
        }
      }
      existingSameItem.dateAllocations = kegDates.map(d => allocMap.get(d));
    } else {
      const dateAllocations = kegDates.map(d => ({
        date: d,
        enabled: perDateQtyMap.has(d),
        qty: perDateQtyMap.has(d) ? perDateQtyMap.get(d) : rawQty
      }));

      rabItems.push({
        id: buildDeterministicId('rab', `${matchedKeg.id}-${rawItemName}`, usedRabIds),
        kegiatanId: matchedKeg.id,
        itemBelanja: rawItemName || 'Item Belanja',
        jenisBelanja,
        kuantitasJml: rawQty,
        kuantitasKet,
        frekuensiJml: activeDatesForRow.length,
        frekuensiKet,
        hargaSatuan,
        dateAllocations
      });
    }
  }

  // Pastikan seluruh dateAllocations item RAB sinkron apabila kegiatan mendapat tambahan tanggal dari baris RAB berikutnya
  for (const item of rabItems) {
    const keg = kegiatans.find(k => k.id === item.kegiatanId);
    if (keg && Array.isArray(keg.tanggalList)) {
      const allocMap = new Map((item.dateAllocations || []).map(a => [a.date, a]));
      const defaultQty = Number(item.kuantitasJml) || 1;
      item.dateAllocations = keg.tanggalList.map(d => {
        if (allocMap.has(d)) return allocMap.get(d);
        return { date: d, enabled: false, qty: defaultQty };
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

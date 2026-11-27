/**
 * ============================================================================
 * GOOGLE APPS SCRIPT BACKEND - SISTEM PERENCANAAN DPPK & RAB 2027
 * ============================================================================
 * Cara Pasang di Google Spreadsheet:
 * 1. Buka Google Spreadsheet Anda:
 *    https://docs.google.com/spreadsheets/d/10iq3XGGjIlgOYo08WsIVDma_EdIo_V4_3Mn8vlfrsyg/edit
 * 2. Klik menu "Extensions" (Ekstensi) -> "Apps Script".
 * 3. Hapus semua kode di Code.gs, lalu tempel (paste) seluruh kode ini.
 * 4. Klik "Deploy" -> "New deployment" (Deployment baru).
 * 5. Pilih jenis: "Web app".
 *    - Description: API Perencanaan 2027
 *    - Execute as: "Me" (Saya)
 *    - Who has access: "Anyone" (Siapa saja)
 * 6. Klik "Deploy", berikan izin akses (Authorize access), lalu salin Web App URL.
 * 7. Tempel Web App URL tersebut di menu "Koneksi Sheet" pada website!
 * ============================================================================
 */

const SHEET_DPPK = 'DPPK';
const SHEET_RAB = 'RAB';
const SHEET_MASTER = 'MASTER';
const SHEET_KATALOG = 'KATALOG';

function doGet(e) {
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const action = (e && e.parameter && e.parameter.action) || 'getAll';
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === 'ping') {
      return jsonResponse({ status: 'ok', message: 'Connected to Google Sheets API', title: ss.getName() });
    }

    const data = readAllFromSheets(ss);
    return jsonResponse({
      status: 'ok',
      updatedAt: new Date().toISOString(),
      spreadsheetName: ss.getName(),
      data: data
    });
  } catch (err) {
    return jsonResponse({ status: 'error', message: err.toString() });
  } finally {
    lock.releaseLock();
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return jsonResponse({ status: 'error', message: 'Server sedang sibuk melayani pengguna lain. Coba beberapa detik lagi.' });
  }
  try {
    const rawBody = e.postData ? e.postData.contents : '{}';
    const payload = JSON.parse(rawBody);
    const action = payload.action || 'saveAll';
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === 'saveAll' && payload.data) {
      writeAllToSheets(ss, payload.data);
      return jsonResponse({
        status: 'ok',
        message: 'Data DPPK & RAB berhasil disimpan ke Google Sheets!',
        updatedAt: new Date().toISOString()
      });
    }

    return jsonResponse({ status: 'error', message: 'Unknown action: ' + action });
  } catch (err) {
    return jsonResponse({ status: 'error', message: err.toString() });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Membaca data dari sheet DPPK, RAB, dan MASTER
 */
function readAllFromSheets(ss) {
  const dppkSheet = ss.getSheetByName(SHEET_DPPK);
  const rabSheet = ss.getSheetByName(SHEET_RAB);
  const masterSheet = ss.getSheetByName(SHEET_MASTER);

  const dppkRows = [];
  if (dppkSheet && dppkSheet.getLastRow() >= 2) {
    const values = dppkSheet.getRange(2, 1, dppkSheet.getLastRow() - 1, 9).getDisplayValues();
    for (let i = 0; i < values.length; i++) {
      const r = values[i];
      if (!r[1] && !r[3] && !r[4]) continue;
      dppkRows.push({
        no: r[0],
        satker: r[1],
        subSatker: r[2],
        program: r[3],
        kegiatan: r[4],
        indikator: r[5],
        sasaran: r[6],
        waktu: r[7],
        anggaran: parseNumber(r[8])
      });
    }
  }

  const rabRows = [];
  if (rabSheet && rabSheet.getLastRow() >= 2) {
    const values = rabSheet.getRange(2, 1, rabSheet.getLastRow() - 1, 14).getDisplayValues();
    for (let i = 0; i < values.length; i++) {
      const r = values[i];
      const colSatker = String(r[1] || '').trim().toUpperCase();
      const colQtyJml = String(r[7] || '').trim().toUpperCase();
      const colQtyKet = String(r[8] || '').trim().toUpperCase();
      if (colSatker === 'SATUAN KERJA' || colQtyJml === 'JML' || colQtyKet === 'KET') continue;
      if (!r[4] && !r[6]) continue;
      rabRows.push({
        no: r[0],
        satker: r[1],
        subSatker: r[2],
        program: r[3],
        kegiatan: r[4],
        tanggal: r[5],
        itemBelanja: r[6],
        kuantitasJml: parseNumber(r[7]),
        kuantitasKet: r[8],
        frekuensiJml: parseNumber(r[9]),
        frekuensiKet: r[10],
        volume: parseNumber(r[11]),
        hargaSatuan: parseNumber(r[12]),
        jumlah: parseNumber(r[13])
      });
    }
  }

  let masterData = null;
  if (masterSheet && masterSheet.getLastRow() >= 2) {
    try {
      const numRows = masterSheet.getLastRow() - 1;
      const chunkVals = masterSheet.getRange(2, 1, numRows, 1).getValues();
      const rawJson = chunkVals.map(function(r) { return r[0] || ''; }).join('');
      if (rawJson) masterData = JSON.parse(rawJson);
    } catch (e) {}
  }

  const katalogSheet = ss.getSheetByName(SHEET_KATALOG);
  const katalogRows = [];
  if (katalogSheet && katalogSheet.getLastRow() >= 2) {
    const kVals = katalogSheet.getRange(2, 1, katalogSheet.getLastRow() - 1, 6).getValues();
    for (let i = 0; i < kVals.length; i++) {
      const kr = kVals[i];
      if (!kr[1]) continue;
      katalogRows.push({
        no: Number(kr[0]) || (i + 1),
        nama: String(kr[1]).trim(),
        hargaDefault: parseNumber(kr[2]),
        maksBiaya: parseNumber(kr[3]),
        satuanDefault: String(kr[4] || 'Unit').trim(),
        jenis: String(kr[5] || 'Barang').trim()
      });
    }
  }

  return {
    dppkRows: dppkRows,
    rabRows: rabRows,
    katalogRows: katalogRows,
    masterData: masterData
  };
}

/**
 * Menulis ulang seluruh data ke sheet DPPK dan RAB dengan format yang rapi
 * serta rumus Excel aktif untuk kolom Anggaran, Volume, dan Jumlah.
 */
function writeAllToSheets(ss, data) {
  // 1. Tulis Sheet DPPK
  let dppkSheet = ss.getSheetByName(SHEET_DPPK);
  if (!dppkSheet) dppkSheet = ss.insertSheet(SHEET_DPPK);

  // Bersihkan isi data lama (baris 2 ke bawah)
  const lastDppkRow = Math.max(dppkSheet.getLastRow(), 2);
  if (lastDppkRow >= 2) {
    dppkSheet.getRange(2, 1, lastDppkRow, 9).clearContent();
  }

  // Pastikan Header DPPK
  const dppkHeaders = [['NO', 'SATUAN KERJA', 'SUB SATUAN KERJA', 'PROGRAM', 'KEGIATAN', 'INDIKATOR CAPAIAN', 'SASARAN', 'WAKTU PELAKSANAAN', 'ANGGARAN']];
  dppkSheet.getRange(1, 1, 1, 9).setValues(dppkHeaders);

  const dppkMatrix = [];
  if (Array.isArray(data.dppkExportRows) && data.dppkExportRows.length > 0) {
    for (let i = 0; i < data.dppkExportRows.length; i++) {
      const r = data.dppkExportRows[i];
      dppkMatrix.push([
        r.no !== undefined && r.no !== null ? r.no : '',
        r.satker || '',
        r.subSatker || '',
        r.program || '',
        r.kegiatan || '',
        r.indikator || '',
        r.sasaran || '',
        r.waktu || '',
        Number(r.anggaran || 0)
      ]);
    }
    dppkSheet.getRange(2, 1, dppkMatrix.length, 9).setValues(dppkMatrix);
  }

  // 2. Tulis Sheet RAB
  let rabSheet = ss.getSheetByName(SHEET_RAB);
  if (!rabSheet) rabSheet = ss.insertSheet(SHEET_RAB);

  const lastRabRow = Math.max(rabSheet.getLastRow(), 3);
  if (lastRabRow >= 3) {
    rabSheet.getRange(3, 1, lastRabRow, 14).clearContent();
  }

  const rabMatrix = [];
  if (Array.isArray(data.rabExportRows) && data.rabExportRows.length > 0) {
    for (let i = 0; i < data.rabExportRows.length; i++) {
      const r = data.rabExportRows[i];
      const qty = Number(r.kuantitasJml || 0);
      const freq = Number(r.frekuensiJml || 0);
      const vol = qty * freq;
      const price = Number(r.hargaSatuan || 0);
      const total = vol * price;
      rabMatrix.push([
        i + 1,
        r.satker || '',
        r.subSatker || '',
        r.program || '',
        r.kegiatan || '',
        r.tanggal || '',
        r.itemBelanja || '',
        qty,
        r.kuantitasKet || '',
        freq,
        r.frekuensiKet || 'Kali',
        vol,
        price,
        total
      ]);
    }
    rabSheet.getRange(3, 1, rabMatrix.length, 14).setValues(rabMatrix);
  }

  // 3. Simpan metadata Master Data (Users & Katalog Custom Ops) di sheet MASTER (tersembunyi)
  // Dilengkapi pemecah otomatis (chunking 45.000 karakter per baris) agar tidak pernah terkena limit 50.000 karakter/sel
  if (data.appState) {
    let masterSheet = ss.getSheetByName(SHEET_MASTER);
    if (!masterSheet) {
      masterSheet = ss.insertSheet(SHEET_MASTER);
      masterSheet.hideSheet();
    }
    const lastMasterRow = Math.max(masterSheet.getLastRow(), 2);
    masterSheet.getRange(1, 1, lastMasterRow, 2).clearContent();
    masterSheet.getRange(1, 1, 1, 2).setValues([['APP_STATE_JSON', 'UPDATED_AT']]);

    const fullJson = JSON.stringify(data.appState);
    const chunkSize = 45000;
    const nowIso = new Date().toISOString();
    const chunkRows = [];
    for (let offset = 0; offset < fullJson.length; offset += chunkSize) {
      chunkRows.push([
        fullJson.slice(offset, offset + chunkSize),
        offset === 0 ? nowIso : ''
      ]);
    }
    if (chunkRows.length === 0) {
      chunkRows.push(['{}', nowIso]);
    }
    masterSheet.getRange(2, 1, chunkRows.length, 2).setValues(chunkRows);
  }

  SpreadsheetApp.flush();
}

function parseNumber(val) {
  if (typeof val === 'number') return val;
  if (!val) return 0;
  const cleaned = String(val).replace(/[^0-9,-]/g, '').replace(',', '.');
  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

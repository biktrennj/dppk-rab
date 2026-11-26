/**
 * Utilitas Pemformatan Rupiah, Angka, dan Tanggal Bahasa Indonesia
 */

const BULAN_INDO = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const BULAN_PENDEK = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'
];

const BULAN_HIJRI_INDO = [
  'Muharram',
  'Safar',
  'Rabiulawal',
  'Rabiulakhir',
  'Jumadilawal',
  'Jumadilakhir',
  'Rajab',
  'Syaban',
  'Ramadan',
  'Syawal',
  'Zulkaidah',
  'Zulhijah'
];

export { BULAN_INDO, BULAN_PENDEK, BULAN_HIJRI_INDO };

/**
 * Mengonversi tanggal Masehi (year, month 0-11, day 1-31) menjadi label tanggal Hijriyah
 * contoh: "22 Jumadilawal" atau "1 Ramadan 1448 H"
 */
export function getHijriDateParts(year, monthIdx, day) {
  const dateObj = new Date(year, monthIdx, day, 12, 0, 0);
  try {
    const fmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
      day: 'numeric',
      month: 'numeric',
      year: 'numeric'
    });
    const parts = fmt.formatToParts(dateObj);
    const hDay = parseInt(parts.find(p => p.type === 'day')?.value || '1', 10);
    const hMonth = parseInt(parts.find(p => p.type === 'month')?.value || '1', 10);
    const hYear = parseInt(parts.find(p => p.type === 'year')?.value || '1448', 10);
    const monthName = BULAN_HIJRI_INDO[(hMonth - 1 + 12) % 12] || 'Muharram';
    return {
      day: hDay,
      month: hMonth,
      monthName,
      year: hYear,
      shortLabel: `${hDay} ${monthName}`,
      fullLabel: `${hDay} ${monthName} ${hYear} H`
    };
  } catch (e) {
    // Fallback algoritma Kuwaiti jika browser tidak mendukung islamic-umalqura
    let d = day;
    let m = monthIdx + 1;
    let y = year;
    if (m < 3) {
      y -= 1;
      m += 12;
    }
    const a = Math.floor(y / 100);
    const b = 2 - a + Math.floor(a / 4);
    const jd = Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + b - 1524;
    const l = jd - 1948440 + 10632;
    const n = Math.floor((l - 1) / 10631);
    const l2 = l - 10631 * n + 354;
    const j = (Math.floor((10985 - l2) / 5316)) * (Math.floor((50 * l2) / 17719)) + (Math.floor(l2 / 5670)) * (Math.floor((43 * l2) / 15238));
    const l3 = l2 - (Math.floor((30 - j) / 15)) * (Math.floor((17719 * j) / 50)) - (Math.floor(j / 16)) * (Math.floor((15238 * j) / 43)) + 29;
    const hMonth = Math.floor((24 * l3) / 709);
    const hDay = l3 - Math.floor((709 * hMonth) / 24);
    const hYear = 30 * n + j - 30;
    const monthName = BULAN_HIJRI_INDO[(hMonth - 1 + 12) % 12] || 'Muharram';
    return {
      day: hDay,
      month: hMonth,
      monthName,
      year: hYear,
      shortLabel: `${hDay} ${monthName}`,
      fullLabel: `${hDay} ${monthName} ${hYear} H`
    };
  }
}

export function formatRupiah(amount, withPrefix = true) {
  const num = Number(amount) || 0;
  const formatted = new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  }).format(num);
  return withPrefix ? `Rp ${formatted}` : formatted;
}

export function formatNumber(amount) {
  const num = Number(amount) || 0;
  return new Intl.NumberFormat('id-ID').format(num);
}

/**
 * Mengubah string YYYY-MM-DD menjadi "10 Januari 2026"
 */
export function formatDateIndo(isoDateStr, shortMonth = false) {
  if (!isoDateStr) return '-';
  // Jika sudah dalam format teks seperti "1 Januari 2026", kembalikan langsung
  if (!/^\d{4}-\d{2}-\d{2}/.test(isoDateStr)) return isoDateStr;
  const parts = isoDateStr.slice(0, 10).split('-');
  const year = parseInt(parts[0], 10);
  const monthIdx = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  if (isNaN(year) || monthIdx < 0 || monthIdx > 11 || isNaN(day)) return isoDateStr;
  const monthName = shortMonth ? BULAN_PENDEK[monthIdx] : BULAN_INDO[monthIdx];
  return `${day} ${monthName} ${year}`;
}

/**
 * Mengubah array tanggal ['2026-01-01', '2026-02-01'] menjadi string gabungan untuk Google Sheet DPPK
 */
export function formatDateListForSheet(tanggalList = []) {
  if (!Array.isArray(tanggalList) || tanggalList.length === 0) return '';
  const sorted = [...tanggalList].sort();
  return sorted.map(d => formatDateIndo(d, false)).join(', ');
}

/**
 * Mengurai string tanggal dari Google Sheet ("1 Januari 2026, 1 Februari 2026" atau "2026-01-10")
 * kembali menjadi array ISO ['2026-01-01', '2026-02-01']
 */
export function parseSheetDateStringToList(rawStr) {
  if (!rawStr) return [];
  const str = String(rawStr).trim();
  if (!str) return [];

  const parts = str
    .replace(/[()]/g, ' ')
    .split(/[,;\n]+/)
    .map(s => s.replace(/^Semua Waktu Pelaksanaan/i, '').trim())
    .filter(Boolean);
  const result = [];

  for (const part of parts) {
    // Cek apabila sudah YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}$/.test(part)) {
      result.push(part);
      continue;
    }
    // Cek apabila format DD/MM/YYYY atau MM/DD/YYYY
    const slashMatch = part.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (slashMatch) {
      const d = slashMatch[1].padStart(2, '0');
      const m = slashMatch[2].padStart(2, '0');
      const y = slashMatch[3];
      result.push(`${y}-${m}-${d}`);
      continue;
    }
    // Cek format "1 Januari 2026" atau "Tanggal 04 April 2026"
    const cleanPart = part.replace(/^Tanggal\s+/i, '').trim();
    const indoMatch = cleanPart.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
    if (indoMatch) {
      const day = indoMatch[1].padStart(2, '0');
      const monthName = indoMatch[2].toLowerCase();
      const year = indoMatch[3];
      const mIdx = BULAN_INDO.findIndex(b => b.toLowerCase() === monthName);
      if (mIdx !== -1) {
        const month = String(mIdx + 1).padStart(2, '0');
        result.push(`${year}-${month}-${day}`);
        continue;
      }
    }
    // Fallback Date parse
    const parsed = new Date(cleanPart);
    if (!isNaN(parsed.getTime())) {
      const y = parsed.getFullYear();
      const m = String(parsed.getMonth() + 1).padStart(2, '0');
      const d = String(parsed.getDate()).padStart(2, '0');
      result.push(`${y}-${m}-${d}`);
    }
  }

  return [...new Set(result)].sort();
}

export function generateId(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
}

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

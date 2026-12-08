/**
 * Konfigurasi Default Aplikasi Perencanaan 2027 (DPPK & RAB)
 * Terhubung dengan Google Spreadsheet:
 * https://docs.google.com/spreadsheets/d/10iq3XGGjIlgOYo08WsIVDma_EdIo_V4_3Mn8vlfrsyg/edit
 */

export const APP_CONFIG = {
  appName: 'E-Perencanaan 2027',
  appSubtitle: 'Sistem Informasi DPPK & RAB Terintegrasi Google Sheets',
  defaultSpreadsheetId: '10iq3XGGjIlgOYo08WsIVDma_EdIo_V4_3Mn8vlfrsyg',
  defaultSpreadsheetUrl: 'https://docs.google.com/spreadsheets/d/10iq3XGGjIlgOYo08WsIVDma_EdIo_V4_3Mn8vlfrsyg/edit?usp=sharing',
  defaultGasWebAppUrl: 'https://script.google.com/macros/s/AKfycbxGBsmYk5Imj9_oacMmbpoJPnZhgep2SuOpQUqq3bbGkGnrW99AZb_ucH-R6vy1_mdc/exec',
  defaultDeploymentId: 'AKfycbxGBsmYk5Imj9_oacMmbpoJPnZhgep2SuOpQUqq3bbGkGnrW99AZb_ucH-R6vy1_mdc',
  sessionTimeoutMs: 30 * 60 * 1000, // 30 menit tidak ada aktivitas -> otomatis logout
  storageKeys: {
    state: 'perencanaan2027_state_v2',
    settings: 'perencanaan2027_settings_v2',
    authSession: 'perencanaan2027_auth_session_v1',
    users: 'perencanaan2027_users_v1',
    katalog: 'perencanaan2027_katalog_v1',
    satkerList: 'perencanaan2027_satker_v1',
    inputDeadline: 'perencanaan2027_input_deadline_v1',
    dirtyTracker: 'perencanaan2027_dirty_tracker_v1'
  }
};

/**
 * DAFTAR USER DEFAULT (KATEGORI: ADMIN & READER)
 */
export const DEFAULT_USERS_LIST = [
  {
    id: 'usr-admin-1',
    namaLengkap: 'Administrator Biktren',
    username: 'admin',
    password: '123',
    role: 'admin',
    createdAt: '2027-01-01'
  },
  {
    id: 'usr-reader-1',
    namaLengkap: 'Tim Perencanaan (Reader)',
    username: 'reader',
    password: '123',
    role: 'reader',
    createdAt: '2027-01-01'
  }
];

/**
 * MASTER SATUAN KERJA & SUB SATUAN KERJA PATEN (BAKU)
 */
export const PERMANENT_SATKER_LIST = [
  {
    id: 'satker-1',
    nama: 'Biro Kepesantrenan Putra',
    kepengurusan: 'Putra',
    isPermanent: true,
    subSatkers: [
      'Biro Kepesantrenan Putra'
    ]
  },
  {
    id: 'satker-2',
    nama: 'Bidang I Putra',
    kepengurusan: 'Putra',
    isPermanent: true,
    subSatkers: [
      'Bidang BK-WA dan Pembinaan Santri Putra',
      'Seksi BK-WA dan Motivasi Santri Putra',
      "Seksi Pembinaan Al-Qur'an Putra",
      'Seksi Pengajian dan Kegiatan Belajar Putra',
      'Seksi Ubudiyah Putra'
    ]
  },
  {
    id: 'satker-3',
    nama: 'Bidang II Putra',
    kepengurusan: 'Putra',
    isPermanent: true,
    subSatkers: [
      'Bidang Penataan Wilayah dan Kesejahteraan Santri Putra',
      'Seksi Logistik dan Kosmara Putra',
      'Seksi Penataan dan Sarana Wilayah Putra',
      'Seksi Sambang dan Mahrom Putra'
    ]
  },
  {
    id: 'satker-4',
    nama: 'Bidang III Putra',
    kepengurusan: 'Putra',
    isPermanent: true,
    subSatkers: [
      'Bidang Keamanan dan Ketertiban Putra',
      'Seksi Humasy dan Intelejen Putra',
      'Seksi Lalin dan Parkir Putra',
      'Seksi Pembinaan dan Operasi Putra',
      'Seksi Penyelidikan dan Penyidik Putra'
    ]
  },
  {
    id: 'satker-5',
    nama: 'Wilayah Syekh Jumadil Kubro (01)',
    kepengurusan: 'Putra',
    isPermanent: true,
    subSatkers: [
      'Wilayah Syekh Jumadil Kubro (01)',
      "Daerah Abu Aswad Ad-Du'ali (N)",
      'Daerah Abu Hasan Asy-Syadzili (S)',
      'Daerah Ibnu Arabi (E)',
      'Daerah Imam Al-Ghazali (F)',
      "Daerah KH. Zaini Mun'im (K)",
      'Daerah Maulana Malik Ibrahim (T)',
      'Daerah Nawawi Al-Bantani (D)',
      'Daerah Nurus Shobah (H)',
      'Daerah Raden Fatah (O)',
      "Daerah Sa'id Al-Makki Al-Manduri (R)",
      'Daerah Sunan Ampel (B)',
      'Daerah Sunan Bonang (P)',
      'Daerah Sunan Drajat (C)',
      'Daerah Sunan Giri (M)',
      'Daerah Sunan Gunung Jati (A)',
      'Daerah Sunan Kalijaga (G)',
      'Daerah Sunan Kudus (J)',
      'Daerah Sunan Muria (L)',
      'Daerah Yasin Al-Fadani (Q)'
    ]
  },
  {
    id: 'satker-6',
    nama: 'Biro Kepesantrenan Putri',
    kepengurusan: 'Putri',
    isPermanent: true,
    subSatkers: [
      'Biro Kepesantrenan Putri'
    ]
  },
  {
    id: 'satker-7',
    nama: 'Bidang I Putri',
    kepengurusan: 'Putri',
    isPermanent: true,
    subSatkers: [
      'Bidang BK-WA dan Pembinaan Santri Putri',
      'Seksi BK-WA dan Motivasi Santri Putri',
      "Seksi Pembinaan Al-Qur'an dan Kegiatan Belajar Putri",
      'Seksi Ubudiyah dan Pengajian Putri'
    ]
  },
  {
    id: 'satker-8',
    nama: 'Bidang II Putri',
    kepengurusan: 'Putri',
    isPermanent: true,
    subSatkers: [
      'Bidang Penataan Wilayah dan Kesejahteraan Santri Putri',
      'Seksi Logistik dan Kosmara Putri',
      'Seksi Sambang dan Mahrom Putri'
    ]
  },
  {
    id: 'satker-9',
    nama: 'Bidang III Putri',
    kepengurusan: 'Putri',
    isPermanent: true,
    subSatkers: [
      'Bidang Keamanan dan Ketertiban Putri',
      'Seksi Pembinaan, Operasi dan Penyidik Putri'
    ]
  },
  {
    id: 'satker-10',
    nama: 'Wilayah Az-Zainiyah (02)',
    kepengurusan: 'Putri',
    isPermanent: true,
    subSatkers: [
      'Wilayah Az-Zainiyah (02)'
    ]
  },
  {
    id: 'satker-11',
    nama: 'Wilayah Al-Hasyimiyah (03)',
    kepengurusan: 'Putri',
    isPermanent: true,
    subSatkers: [
      'Wilayah Al-Hasyimiyah (03)'
    ]
  }
];

/**
 * State awal: DPPK & RAB dikosongkan (siap diisi dari awal),
 * dengan Master Satuan Kerja & Sub Satuan Kerja Paten.
 */
export const INITIAL_SEED_DATA = {
  master: {
    satkerList: JSON.parse(JSON.stringify(PERMANENT_SATKER_LIST)),
    users: JSON.parse(JSON.stringify(DEFAULT_USERS_LIST)),
    satuanKuantitas: ['Orang', 'Majelis', 'Paket', 'Set', 'Lembar', 'Buku', 'Eks', 'Kotak', 'Unit', 'Kegiatan', 'Daerah', 'Wilayah'],
    satuanFrekuensi: ['Kali', 'Bulan', 'Hari', 'Minggu', 'Semester', 'Tahun', 'Sesi'],
    katalogItemBelanja: [
      { nama: 'Mamiri', satuanDefault: 'Orang', hargaDefault: 5000 },
      { nama: 'Mamirat (Nasi Kotak)', satuanDefault: 'Orang', hargaDefault: 15000 },
      { nama: 'Bisyaroh Asatidz', satuanDefault: 'Orang', hargaDefault: 250000 },
      { nama: 'Cetak Sanad', satuanDefault: 'Paket', hargaDefault: 25000 },
      { nama: 'Sertifikat', satuanDefault: 'Lembar', hargaDefault: 10000 },
      { nama: 'Kitab', satuanDefault: 'Paket', hargaDefault: 200000 },
      { nama: 'ATK & Fotokopi Instrumen', satuanDefault: 'Paket', hargaDefault: 50000 },
      { nama: 'Banner / Spanduk Kegiatan', satuanDefault: 'Unit', hargaDefault: 75000 }
    ]
  },

  programs: [],
  kegiatans: [],
  rabItems: []
};

/**
 * Central State Management (Store) untuk DPPK & RAB
 * Mengelola relasi otomatis:
 * Satuan Kerja -> Sub Satuan Kerja -> Program -> Kegiatan (+Multi Tanggal) -> RAB
 *
 * Setiap item RAB memiliki `dateAllocations`:
 *   Array [{ date: '2027-01-27', enabled: true, qty: 10 }, ...]
 * sehingga:
 *   - Di Website: Tampil Rekap Setahun (QTY SETAHUN = Sum(qty), TOTAL SETAHUN = Sum(qty) * hargaSatuan)
 *     sekaligus Detail Per Waktu Pelaksanaan (Kartu per Tanggal Pelaksanaan).
 *   - Di Google Sheet (Opsi A): Setiap tanggal pelaksanaan yang dicentang (enabled && qty > 0)
 *     ditulis sebagai 1 baris rinci di sheet RAB dengan Tanggal Pelaksanaan spesifik,
 *     Kuantitas = qty tanggal tersebut, Frekuensi = 1 Kali, Volume = qty, Jumlah = qty * hargaSatuan.
 */

import { APP_CONFIG, INITIAL_SEED_DATA, PERMANENT_SATKER_LIST, DEFAULT_USERS_LIST } from '../config/constants.js?v=202732';
import { KATALOG_SHEET_DATA } from '../config/katalogData.js?v=202732';
import { formatDateIndo, formatDateListForSheet, generateId } from '../utils/formatters.js?v=202732';

function normalizeCompareText(str) {
  return String(str || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function buildDeterministicRecordId(prefix, rawKey, usedSet) {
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

class Store {
  constructor() {
    this.listeners = [];
    this.dirtyTracker = this.loadDirtyTracker();
    this.state = this.loadState();
    this.settings = this.loadSettings();
    this.sessionExpiredOnStartup = false;
    this.lastActivityWriteAt = 0;
    this.currentUser = this.loadAuthSession();
  }

  getEmptyDirtyTracker() {
    return {
      upsertedPrograms: {},
      deletedPrograms: {},
      upsertedKegiatans: {},
      deletedKegiatans: {},
      upsertedRabItems: {},
      deletedRabItems: {},
      upsertedUsers: {},
      deletedUsers: {},
      deadlineModified: false,
      katalogModified: false,
      satkerModified: false,
      fullResetRequested: false,
      lastModifiedAt: 0
    };
  }

  loadDirtyTracker() {
    try {
      const raw = localStorage.getItem(APP_CONFIG.storageKeys.dirtyTracker);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return { ...this.getEmptyDirtyTracker(), ...parsed };
        }
      }
    } catch (e) { }
    return this.getEmptyDirtyTracker();
  }

  saveDirtyTracker() {
    try {
      localStorage.setItem(APP_CONFIG.storageKeys.dirtyTracker, JSON.stringify(this.dirtyTracker));
    } catch (e) { }
  }

  clearDirtyTracker() {
    this.dirtyTracker = this.getEmptyDirtyTracker();
    this.saveDirtyTracker();
  }

  clearDataDirtyOnly() {
    this.dirtyTracker.upsertedPrograms = {};
    this.dirtyTracker.deletedPrograms = {};
    this.dirtyTracker.upsertedKegiatans = {};
    this.dirtyTracker.deletedKegiatans = {};
    this.dirtyTracker.upsertedRabItems = {};
    this.dirtyTracker.deletedRabItems = {};
    this.dirtyTracker.fullResetRequested = false;
    this.saveDirtyTracker();
  }

  hasPendingDataMutations() {
    const d = this.dirtyTracker;
    return Boolean(
      d.fullResetRequested ||
      Object.keys(d.upsertedPrograms || {}).length > 0 ||
      Object.keys(d.deletedPrograms || {}).length > 0 ||
      Object.keys(d.upsertedKegiatans || {}).length > 0 ||
      Object.keys(d.deletedKegiatans || {}).length > 0 ||
      Object.keys(d.upsertedRabItems || {}).length > 0 ||
      Object.keys(d.deletedRabItems || {}).length > 0
    );
  }

  hasAnyDirtyChanges() {
    const d = this.dirtyTracker;
    return Boolean(
      this.hasPendingDataMutations() ||
      d.deadlineModified ||
      d.katalogModified ||
      d.satkerModified ||
      Object.keys(d.upsertedUsers || {}).length > 0 ||
      Object.keys(d.deletedUsers || {}).length > 0
    );
  }

  markProgramUpserted(prog) {
    if (!prog) return;
    this.dirtyTracker.upsertedPrograms[prog.id] = {
      id: prog.id,
      kode: prog.kode,
      nama: prog.nama
    };
    this.dirtyTracker.lastModifiedAt = Date.now();
    this.saveDirtyTracker();
  }

  markProgramDeleted(prog) {
    if (!prog) return;
    delete this.dirtyTracker.upsertedPrograms[prog.id];
    this.dirtyTracker.deletedPrograms[prog.id] = {
      id: prog.id,
      kode: prog.kode,
      nama: prog.nama
    };
    this.dirtyTracker.lastModifiedAt = Date.now();
    this.saveDirtyTracker();
  }

  markKegiatanUpserted(keg, prevMeta = null) {
    if (!keg) return;
    const prog = this.state.programs.find(p => p.id === keg.programId);
    const prevRecord = this.dirtyTracker.upsertedKegiatans[keg.id];
    this.dirtyTracker.upsertedKegiatans[keg.id] = {
      id: keg.id,
      kode: keg.kode,
      satker: keg.satker,
      subSatker: keg.subSatker,
      nama: keg.nama,
      programNama: prog ? prog.nama : '',
      prevId: prevRecord?.prevId || prevMeta?.id || keg.id,
      prevKode: prevRecord?.prevKode || prevMeta?.kode || keg.kode,
      prevNama: prevRecord?.prevNama || prevMeta?.nama || keg.nama,
      prevSatker: prevRecord?.prevSatker || prevMeta?.satker || keg.satker,
      prevSubSatker: prevRecord?.prevSubSatker || prevMeta?.subSatker || keg.subSatker
    };
    this.dirtyTracker.lastModifiedAt = Date.now();
    this.saveDirtyTracker();
  }

  markKegiatanDeleted(keg) {
    if (!keg) return;
    delete this.dirtyTracker.upsertedKegiatans[keg.id];
    this.dirtyTracker.deletedKegiatans[keg.id] = {
      id: keg.id,
      kode: keg.kode,
      satker: keg.satker,
      subSatker: keg.subSatker,
      nama: keg.nama
    };
    this.dirtyTracker.lastModifiedAt = Date.now();
    this.saveDirtyTracker();
  }

  markRabItemUpserted(rab, prevMeta = null) {
    if (!rab) return;
    const keg = this.state.kegiatans.find(k => k.id === rab.kegiatanId);
    const prevRecord = this.dirtyTracker.upsertedRabItems[rab.id];
    this.dirtyTracker.upsertedRabItems[rab.id] = {
      id: rab.id,
      kegiatanId: rab.kegiatanId,
      kegiatanKode: keg ? keg.kode : '',
      kegiatanNama: keg ? keg.nama : '',
      satker: keg ? keg.satker : '',
      subSatker: keg ? keg.subSatker : '',
      itemBelanja: rab.itemBelanja,
      prevId: prevRecord?.prevId || prevMeta?.id || rab.id,
      prevItemBelanja: prevRecord?.prevItemBelanja || prevMeta?.itemBelanja || rab.itemBelanja,
      prevKegiatanNama: prevRecord?.prevKegiatanNama || prevMeta?.kegiatanNama || (keg ? keg.nama : '')
    };
    this.dirtyTracker.lastModifiedAt = Date.now();
    this.saveDirtyTracker();
  }

  markRabItemDeleted(rab) {
    if (!rab) return;
    const keg = this.state.kegiatans.find(k => k.id === rab.kegiatanId);
    delete this.dirtyTracker.upsertedRabItems[rab.id];
    this.dirtyTracker.deletedRabItems[rab.id] = {
      id: rab.id,
      kegiatanId: rab.kegiatanId,
      kegiatanKode: keg ? keg.kode : '',
      kegiatanNama: keg ? keg.nama : '',
      satker: keg ? keg.satker : '',
      subSatker: keg ? keg.subSatker : '',
      itemBelanja: rab.itemBelanja
    };
    this.dirtyTracker.lastModifiedAt = Date.now();
    this.saveDirtyTracker();
  }

  loadUsersFromStorage() {
    try {
      const rawUsers = localStorage.getItem(APP_CONFIG.storageKeys.users);
      if (rawUsers) {
        const parsed = JSON.parse(rawUsers);
        if (parsed && Array.isArray(parsed.users) && parsed.users.length > 0) {
          return {
            users: parsed.users,
            usersUpdatedAt: Number(parsed.usersUpdatedAt) || 0
          };
        }
      }
    } catch (e) { }
    return null;
  }

  saveUsersToStorage(usersList, updatedAt = Date.now()) {
    try {
      localStorage.setItem(
        APP_CONFIG.storageKeys.users,
        JSON.stringify({
          users: usersList,
          usersUpdatedAt: updatedAt
        })
      );
    } catch (e) { }
  }

  loadInputDeadlineFromStorage() {
    try {
      const raw = localStorage.getItem(APP_CONFIG.storageKeys.inputDeadline);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            enabled: Boolean(parsed.enabled),
            startAt: String(parsed.startAt || ''),
            endAt: String(parsed.endAt || ''),
            note: String(parsed.note || ''),
            updatedAt: Number(parsed.updatedAt) || 0,
            updatedBy: String(parsed.updatedBy || '')
          };
        }
      }
    } catch (e) { }
    return null;
  }

  saveInputDeadlineToStorage(configObj) {
    try {
      localStorage.setItem(APP_CONFIG.storageKeys.inputDeadline, JSON.stringify(configObj));
    } catch (e) { }
  }

  loadSatkerFromStorage() {
    try {
      const raw = localStorage.getItem(APP_CONFIG.storageKeys.satkerList);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.satkerList) && parsed.satkerList.length > 0) {
          return {
            satkerList: parsed.satkerList,
            satkerUpdatedAt: Number(parsed.satkerUpdatedAt) || 0
          };
        }
      }
    } catch (e) { }
    return null;
  }

  saveSatkerToStorage(satkerList, updatedAt = Date.now()) {
    try {
      localStorage.setItem(
        APP_CONFIG.storageKeys.satkerList,
        JSON.stringify({
          satkerList,
          satkerUpdatedAt: updatedAt
        })
      );
    } catch (e) { }
  }

  loadState() {
    const dedicatedUsers = this.loadUsersFromStorage();
    const dedicatedDeadline = this.loadInputDeadlineFromStorage();
    const dedicatedSatker = this.loadSatkerFromStorage();
    try {
      const saved = localStorage.getItem(APP_CONFIG.storageKeys.state);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.programs) && Array.isArray(parsed.kegiatans)) {
          parsed.master = parsed.master || {};
          if (dedicatedSatker && dedicatedSatker.satkerList.length > 0) {
            parsed.master.satkerList = dedicatedSatker.satkerList;
            parsed.master.satkerUpdatedAt = dedicatedSatker.satkerUpdatedAt;
          } else if (!Array.isArray(parsed.master.satkerList) || parsed.master.satkerList.length === 0) {
            parsed.master.satkerList = JSON.parse(JSON.stringify(PERMANENT_SATKER_LIST));
            parsed.master.satkerUpdatedAt = 0;
          }
          if (dedicatedUsers && dedicatedUsers.users.length > 0) {
            parsed.master.users = dedicatedUsers.users;
            parsed.master.usersUpdatedAt = dedicatedUsers.usersUpdatedAt;
          } else if (!Array.isArray(parsed.master.users) || parsed.master.users.length === 0) {
            parsed.master.users = JSON.parse(JSON.stringify(DEFAULT_USERS_LIST));
            parsed.master.usersUpdatedAt = 0;
          }
          if (dedicatedDeadline && dedicatedDeadline.updatedAt > 0) {
            parsed.master.inputDeadline = dedicatedDeadline;
          }
          return parsed;
        }
      }
    } catch (e) {
      console.warn('Gagal memuat state dari localStorage, menggunakan seed data:', e);
    }
    const seed = JSON.parse(JSON.stringify(INITIAL_SEED_DATA));
    if (dedicatedSatker && dedicatedSatker.satkerList.length > 0) {
      seed.master.satkerList = dedicatedSatker.satkerList;
      seed.master.satkerUpdatedAt = dedicatedSatker.satkerUpdatedAt;
    }
    if (dedicatedUsers && dedicatedUsers.users.length > 0) {
      seed.master.users = dedicatedUsers.users;
      seed.master.usersUpdatedAt = dedicatedUsers.usersUpdatedAt;
    }
    if (dedicatedDeadline && dedicatedDeadline.updatedAt > 0) {
      seed.master.inputDeadline = dedicatedDeadline;
    }
    return seed;
  }

  getSessionTimeoutMs() {
    return Number(APP_CONFIG.sessionTimeoutMs) || (30 * 60 * 1000);
  }

  loadAuthSession() {
    try {
      const raw = localStorage.getItem(APP_CONFIG.storageKeys.authSession);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.username) {
          const timeoutMs = this.getSessionTimeoutMs();
          const now = Date.now();
          const lastActiveAt = Number(parsed.lastActivityAt) || Number(parsed.loginAt) || 0;

          // Cek kebijakan sesi saat browser ditutup dan dibuka kembali:
          // Jika sudah tidak ada aktivitas melebihi 30 menit, otomatis hapus sesi (logout)
          if (lastActiveAt > 0 && (now - lastActiveAt) >= timeoutMs) {
            this.sessionExpiredOnStartup = true;
            localStorage.removeItem(APP_CONFIG.storageKeys.authSession);
            return null;
          }

          // Pastikan user masih ada di daftar users
          const users = this.getUsers();
          const matched = users.find(u => u.username.toLowerCase() === String(parsed.username).toLowerCase());
          if (matched) {
            const refreshedSession = {
              id: matched.id,
              namaLengkap: matched.namaLengkap,
              username: matched.username,
              role: matched.role,
              loginAt: Number(parsed.loginAt) || now,
              lastActivityAt: now
            };
            this.lastActivityWriteAt = now;
            localStorage.setItem(APP_CONFIG.storageKeys.authSession, JSON.stringify(refreshedSession));
            return refreshedSession;
          }
        }
      }
    } catch (e) { }
    return null;
  }

  saveAuthSession(userObj) {
    try {
      if (userObj) {
        const now = Date.now();
        const sessionUser = {
          id: userObj.id,
          namaLengkap: userObj.namaLengkap,
          username: userObj.username,
          role: userObj.role,
          loginAt: Number(userObj.loginAt) || now,
          lastActivityAt: now
        };
        this.currentUser = sessionUser;
        this.lastActivityWriteAt = now;
        this.sessionExpiredOnStartup = false;
        localStorage.setItem(APP_CONFIG.storageKeys.authSession, JSON.stringify(sessionUser));
      } else {
        this.currentUser = null;
        this.lastActivityWriteAt = 0;
        localStorage.removeItem(APP_CONFIG.storageKeys.authSession);
      }
    } catch (e) { }
    this.notify();
  }

  /**
   * Mereset waktu timeout sesi saat pengguna aktif berinteraksi dengan aplikasi.
   * Penulisan ke localStorage di-throttle setiap 15 detik agar performa tetap ringan
   * sekaligus tersinkron antar tab browser.
   */
  recordUserActivity(forceWrite = false) {
    if (!this.currentUser || !this.currentUser.username) return;
    const now = Date.now();
    this.currentUser.lastActivityAt = now;

    if (forceWrite || (now - (this.lastActivityWriteAt || 0)) >= 15000) {
      this.lastActivityWriteAt = now;
      try {
        localStorage.setItem(APP_CONFIG.storageKeys.authSession, JSON.stringify(this.currentUser));
      } catch (e) { }
    }
  }

  /**
   * Mengecek apakah sesi pengguna telah melewati batas waktu tidak aktif (30 menit).
   * Memperhitungkan juga aktivitas terbaru dari tab browser lain melalui localStorage.
   */
  hasSessionTimedOut() {
    if (!this.currentUser || !this.currentUser.username) return false;
    const timeoutMs = this.getSessionTimeoutMs();
    const now = Date.now();
    let lastActiveAt = Number(this.currentUser.lastActivityAt) || Number(this.currentUser.loginAt) || now;

    try {
      const raw = localStorage.getItem(APP_CONFIG.storageKeys.authSession);
      if (!raw) {
        return true;
      }
      const parsed = JSON.parse(raw);
      if (parsed && Number(parsed.lastActivityAt) > lastActiveAt) {
        lastActiveAt = Number(parsed.lastActivityAt);
        this.currentUser.lastActivityAt = lastActiveAt;
      }
    } catch (e) { }

    return (now - lastActiveAt) >= timeoutMs;
  }

  isLoggedIn() {
    return Boolean(this.currentUser && this.currentUser.username);
  }

  isAdmin() {
    return Boolean(this.currentUser && this.currentUser.role === 'admin');
  }

  /**
   * Mengecek apakah akun yang sedang login adalah Administrator Biktren (Akun Utama Admin)
   */
  isPrimarySuperAdmin() {
    if (!this.currentUser || this.currentUser.role !== 'admin') return false;
    const uname = String(this.currentUser.username || '').trim().toLowerCase();
    const fname = String(this.currentUser.namaLengkap || '').trim().toLowerCase();
    return (
      uname === 'admin' ||
      this.currentUser.id === 'usr-admin-1' ||
      fname.includes('administrator biktren')
    );
  }

  /**
   * Mengambil konfigurasi Batas Waktu Input/Edit/Ubah Perencanaan DPPK & RAB
   */
  getInputDeadlineConfig() {
    this.state.master = this.state.master || {};
    if (!this.state.master.inputDeadline) {
      const fromStorage = this.loadInputDeadlineFromStorage();
      this.state.master.inputDeadline = fromStorage || {
        enabled: false,
        startAt: '',
        endAt: '',
        note: '',
        updatedAt: 0,
        updatedBy: ''
      };
    }
    return this.state.master.inputDeadline;
  }

  /**
   * Menyimpan pengaturan Batas Waktu Input/Edit/Ubah DPPK & RAB
   */
  setInputDeadlineConfig({ enabled, startAt, endAt, note }) {
    const prevVersion = Number(this.state.master?.inputDeadline?.version) || 0;
    const config = {
      enabled: Boolean(enabled),
      startAt: String(startAt || '').trim(),
      endAt: String(endAt || '').trim(),
      note: String(note || '').trim(),
      version: prevVersion + 1,
      updatedAt: Date.now(),
      updatedBy: this.currentUser ? this.currentUser.namaLengkap : 'Administrator Biktren'
    };
    this.state.master = this.state.master || {};
    this.state.master.inputDeadline = config;
    this.dirtyTracker.deadlineModified = true;
    this.dirtyTracker.lastModifiedAt = Date.now();
    this.saveDirtyTracker();
    this.saveInputDeadlineToStorage(config);
    this.saveState(true);
    return config;
  }

  /**
   * Mengecek status periode batas waktu input/edit/ubah DPPK & RAB saat ini
   */
  getInputDeadlineStatus() {
    const cfg = this.getInputDeadlineConfig();
    if (!cfg || !cfg.enabled || (!cfg.startAt && !cfg.endAt)) {
      return {
        isActive: false,
        isLocked: false,
        reason: 'open',
        config: cfg,
        label: 'Akses Input/Edit DPPK & RAB Terbuka (Tanpa Batas Waktu)'
      };
    }

    const nowMs = Date.now();
    const startMs = cfg.startAt ? new Date(cfg.startAt).getTime() : null;
    const endMs = cfg.endAt ? new Date(cfg.endAt).getTime() : null;

    const formatDt = (isoStr) => {
      if (!isoStr) return '-';
      const dt = new Date(isoStr);
      if (isNaN(dt.getTime())) return isoStr;
      return dt.toLocaleString('id-ID', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      }) + ' WIB';
    };

    const startFormatted = cfg.startAt ? formatDt(cfg.startAt) : '';
    const endFormatted = cfg.endAt ? formatDt(cfg.endAt) : '';

    if (startMs && !isNaN(startMs) && nowMs < startMs) {
      return {
        isActive: true,
        isLocked: true,
        reason: 'before_start',
        config: cfg,
        startFormatted,
        endFormatted,
        label: `Periode input/edit DPPK & RAB belum dibuka (Dibuka mulai ${startFormatted}${endFormatted ? ` s/d ${endFormatted}` : ''}).`
      };
    }

    if (endMs && !isNaN(endMs) && nowMs > endMs) {
      return {
        isActive: true,
        isLocked: true,
        reason: 'expired',
        config: cfg,
        startFormatted,
        endFormatted,
        label: `Batas waktu input/edit/ubah DPPK & RAB telah berakhir pada ${endFormatted}.`
      };
    }

    return {
      isActive: true,
      isLocked: false,
      reason: 'within_window',
      config: cfg,
      startFormatted,
      endFormatted,
      label: `Periode input/edit DPPK & RAB sedang dibuka${endFormatted ? ` hingga ${endFormatted}` : ''}.`
    };
  }

  /**
   * Mengecek apakah saat ini DPPK & RAB terkunci karena batas waktu
   */
  isDppkRabLocked() {
    return this.getInputDeadlineStatus().isLocked;
  }

  assertDppkRabEditable() {
    const status = this.getInputDeadlineStatus();
    if (status.isLocked) {
      throw new Error(status.label + (status.config?.note ? ` (${status.config.note})` : ''));
    }
  }

  login(username, password) {
    const cleanUser = String(username || '').trim().toLowerCase();
    const cleanPass = String(password || '');
    const users = this.getUsers();
    const found = users.find(
      u => String(u.username || '').trim().toLowerCase() === cleanUser && String(u.password || '') === cleanPass
    );
    if (!found) {
      return { ok: false, message: 'Username atau password tidak sesuai!' };
    }
    this.saveAuthSession(found);
    return { ok: true, user: this.currentUser };
  }

  logout() {
    this.saveAuthSession(null);
  }

  loadSettings() {
    const defaultSettings = {
      spreadsheetId: APP_CONFIG.defaultSpreadsheetId,
      spreadsheetUrl: APP_CONFIG.defaultSpreadsheetUrl,
      gasWebAppUrl: APP_CONFIG.defaultGasWebAppUrl || '',
      autoSync: false,
      lastSyncAt: null,
      lastSyncStatus: 'local'
    };
    try {
      const saved = localStorage.getItem(APP_CONFIG.storageKeys.settings);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (!parsed.gasWebAppUrl && APP_CONFIG.defaultGasWebAppUrl) {
          parsed.gasWebAppUrl = APP_CONFIG.defaultGasWebAppUrl;
        }
        return { ...defaultSettings, ...parsed };
      }
    } catch (e) { }
    return defaultSettings;
  }

  saveState(markUnsynced = true) {
    try {
      localStorage.setItem(APP_CONFIG.storageKeys.state, JSON.stringify(this.state));
      if (markUnsynced && this.settings.gasWebAppUrl) {
        this.settings.lastSyncStatus = 'unsynced';
        this.saveSettings(false);
      }
    } catch (e) {
      console.error('Gagal menyimpan state:', e);
    }
    this.notify();
  }

  saveSettings(notifyListeners = true) {
    try {
      localStorage.setItem(APP_CONFIG.storageKeys.settings, JSON.stringify(this.settings));
    } catch (e) { }
    if (notifyListeners) this.notify();
  }

  /**
   * Menyimpan & memuat state UI (posisi menu aktif & filter aktif di DPPK, RAB, Kalender Kerja)
   * menggunakan sessionStorage agar saat halaman di-refresh, filter dan posisi menu tetap terjaga.
   */
  getUiState(key, fallback) {
    try {
      const raw = sessionStorage.getItem('perencanaan2027_ui_state_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed[key] !== undefined) {
          return parsed[key];
        }
      }
    } catch (e) { }
    return fallback;
  }

  saveUiState(key, value) {
    try {
      const raw = sessionStorage.getItem('perencanaan2027_ui_state_v1');
      const parsed = raw ? JSON.parse(raw) : {};
      parsed[key] = value;
      sessionStorage.setItem('perencanaan2027_ui_state_v1', JSON.stringify(parsed));
    } catch (e) { }
  }

  subscribe(listener) {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  notify() {
    for (const listener of this.listeners) {
      listener(this.state, this.settings);
    }
  }

  resetToSeedData() {
    this.state = JSON.parse(JSON.stringify(INITIAL_SEED_DATA));
    this.dirtyTracker = this.getEmptyDirtyTracker();
    this.dirtyTracker.fullResetRequested = true;
    this.dirtyTracker.lastModifiedAt = Date.now();
    this.saveDirtyTracker();
    this.saveState();
  }

  /**
   * Menggabungkan (Smart Diff Merge) data terbaru dari Google Sheets (`cloudState`)
   * dengan perubahan spesifik yang baru saja dilakukan oleh user di browser ini (`dirtyTracker`).
   *
   * Manfaat Utama:
   * - Jika User 1 mengedit Item A dan User 2 mengedit Item B di waktu berbeda/bersamaan,
   *   saat User 2 menyimpan, sistem mengambil Item A terbaru milik User 1 dari Cloud lalu
   *   menerapkan perubahan Item B milik User 2 di atasnya. Tidak ada lagi data yang saling menimpa!
   * - Bebas dari masalah jam komputer yang tidak sinkron (Clock Skew) untuk Users, Katalog, dan Deadline.
   * - Merapikan ulang nomor kode Kegiatan jika 2 user menambah kegiatan pada Program yang sama di saat bersamaan.
   */
  mergeCloudStateWithLocalDirty(cloudState) {
    cloudState.master = cloudState.master || {};

    const d = this.dirtyTracker || this.getEmptyDirtyTracker();

    // 0. SINKRONISASI MASTER SATUAN KERJA & SUB SATUAN KERJA
    const localSatkerObj = this.loadSatkerFromStorage();
    const localSatkerList = localSatkerObj?.satkerList || this.state.master?.satkerList;
    const cloudSatkerList = Array.isArray(cloudState.master.satkerList) && cloudState.master.satkerList.length > 0
      ? cloudState.master.satkerList
      : null;

    if (d.satkerModified && Array.isArray(localSatkerList) && localSatkerList.length > 0) {
      cloudState.master.satkerList = JSON.parse(JSON.stringify(localSatkerList));
      cloudState.master.satkerUpdatedAt = Date.now();
      this.saveSatkerToStorage(cloudState.master.satkerList, cloudState.master.satkerUpdatedAt);
    } else if (cloudSatkerList) {
      cloudState.master.satkerList = JSON.parse(JSON.stringify(cloudSatkerList));
      cloudState.master.satkerUpdatedAt = Number(cloudState.master.satkerUpdatedAt) || Date.now();
      this.saveSatkerToStorage(cloudState.master.satkerList, cloudState.master.satkerUpdatedAt);
    } else if (Array.isArray(localSatkerList) && localSatkerList.length > 0) {
      cloudState.master.satkerList = JSON.parse(JSON.stringify(localSatkerList));
      cloudState.master.satkerUpdatedAt = Number(localSatkerObj?.satkerUpdatedAt) || 0;
    } else {
      cloudState.master.satkerList = JSON.parse(JSON.stringify(PERMANENT_SATKER_LIST));
      cloudState.master.satkerUpdatedAt = 0;
    }

    // 1. SINKRONISASI BATAS WAKTU INPUT (DEADLINE)
    // Selalu utamakan dari Cloud kecuali Administrator Biktren baru saja mengubah deadline di sesi lokal ini
    const localDeadline = this.loadInputDeadlineFromStorage() || this.state.master?.inputDeadline;
    const cloudDeadline = cloudState.master?.inputDeadline;
    if (d.deadlineModified && this.isPrimarySuperAdmin() && localDeadline) {
      const nextVer = Math.max(Number(localDeadline.version) || 1, (Number(cloudDeadline?.version) || 0) + 1);
      cloudState.master.inputDeadline = { ...localDeadline, version: nextVer };
      this.saveInputDeadlineToStorage(cloudState.master.inputDeadline);
    } else if (cloudDeadline) {
      cloudState.master.inputDeadline = cloudDeadline;
      this.saveInputDeadlineToStorage(cloudDeadline);
    } else if (localDeadline) {
      cloudState.master.inputDeadline = localDeadline;
    }

    // 2. SINKRONISASI DAFTAR USERS (PER-USER RECORD MERGE, BEBAS CLOCK SKEW)
    const localUsers = this.getUsers();
    const cloudUsers = Array.isArray(cloudState.master.users) && cloudState.master.users.length > 0
      ? [...cloudState.master.users]
      : [...localUsers];
    const deletedUsersMap = d.deletedUsers || {};
    const upsertedUsersMap = d.upsertedUsers || {};

    let mergedUsers = cloudUsers.filter(u =>
      !deletedUsersMap[u.id] &&
      !Object.values(deletedUsersMap).some(del => normalizeCompareText(del.username) === normalizeCompareText(u.username))
    );

    for (const [uid, meta] of Object.entries(upsertedUsersMap)) {
      const localUsr = localUsers.find(u => u.id === uid || normalizeCompareText(u.username) === normalizeCompareText(meta.username));
      if (!localUsr) continue;
      const existingIdx = mergedUsers.findIndex(u =>
        u.id === localUsr.id ||
        normalizeCompareText(u.username) === normalizeCompareText(meta.prevUsername || localUsr.username)
      );
      if (existingIdx >= 0) {
        mergedUsers[existingIdx] = { ...mergedUsers[existingIdx], ...localUsr };
      } else {
        mergedUsers.push({ ...localUsr });
      }
    }

    if (mergedUsers.length === 0) {
      mergedUsers = JSON.parse(JSON.stringify(DEFAULT_USERS_LIST));
    }
    const mergedUsersUpdatedAt = Math.max(Number(cloudState.master.usersUpdatedAt) || 0, Date.now());
    cloudState.master.users = mergedUsers;
    cloudState.master.usersUpdatedAt = mergedUsersUpdatedAt;
    this.saveUsersToStorage(mergedUsers, mergedUsersUpdatedAt);

    // 3. SINKRONISASI KATALOG CUSTOM OPS (UNION MERGE)
    const localKatOps = this.state.master?.katalogCustomOps;
    const cloudKatOps = cloudState.master?.katalogCustomOps;
    if (localKatOps && cloudKatOps) {
      const deletedSet = new Set([...(cloudKatOps.deleted || []), ...(localKatOps.deleted || [])].map(Number));
      const editedMerged = { ...(cloudKatOps.edited || {}), ...(localKatOps.edited || {}) };
      const addedMap = new Map();
      for (const it of [...(cloudKatOps.added || []), ...(localKatOps.added || [])]) {
        if (it && !deletedSet.has(Number(it.no))) {
          addedMap.set(Number(it.no), it);
        }
      }
      cloudState.master.katalogCustomOps = {
        updatedAt: Date.now(),
        deleted: [...deletedSet],
        edited: editedMerged,
        added: [...addedMap.values()]
      };
    } else if (localKatOps || cloudKatOps) {
      cloudState.master.katalogCustomOps = localKatOps || cloudKatOps;
    }
    if (Array.isArray(cloudState.master.katalogSheet) && cloudState.master.katalogSheet.length > 0) {
      cloudState.master.katalogSheet = this.applyKatalogCustomOps(cloudState.master.katalogSheet, cloudState.master.katalogCustomOps);
      this.saveKatalogToStorage(cloudState.master.katalogSheet);
    }

    // 4. CEK APAKAH BATAS WAKTU SUDAH TERKUNCI DI CLOUD
    // Jika di Cloud batas waktu sudah ditutup oleh Administrator Biktren, maka perubahan DPPK/RAB lokal
    // yang terlambat dari user lain tidak boleh menimpa data Cloud!
    this.state.master.inputDeadline = cloudState.master.inputDeadline;
    const deadlineLockedNow = this.isDppkRabLocked();

    if (deadlineLockedNow && !this.isPrimarySuperAdmin()) {
      this.clearDataDirtyOnly();
    }

    // Jika tidak ada perubahan DPPK/RAB lokal yang belum tersinkron, langsung gunakan data Cloud 100%
    if (!this.hasPendingDataMutations()) {
      return {
        mergedState: cloudState,
        blockedByDeadline: deadlineLockedNow && !this.isPrimarySuperAdmin()
      };
    }

    // Jika Administrator Biktren baru saja melakukan Reset Data Penuh
    if (d.fullResetRequested && this.isPrimarySuperAdmin()) {
      cloudState.programs = [];
      cloudState.kegiatans = [];
      cloudState.rabItems = [];
      return { mergedState: cloudState, blockedByDeadline: false };
    }

    // 5. SMART DIFF MERGE UNTUK PROGRAMS, KEGIATANS, & RAB ITEMS
    let mergedPrograms = Array.isArray(cloudState.programs) ? [...cloudState.programs] : [];
    let mergedKegiatans = Array.isArray(cloudState.kegiatans) ? [...cloudState.kegiatans] : [];
    let mergedRabItems = Array.isArray(cloudState.rabItems) ? [...cloudState.rabItems] : [];

    // A. Terapkan Penghapusan Program Lokal
    for (const delProg of Object.values(d.deletedPrograms || {})) {
      const targetProg = mergedPrograms.find(p =>
        p.id === delProg.id ||
        normalizeCompareText(p.nama) === normalizeCompareText(delProg.nama)
      );
      if (targetProg) {
        const childKegIds = mergedKegiatans.filter(k => k.programId === targetProg.id).map(k => k.id);
        mergedRabItems = mergedRabItems.filter(r => !childKegIds.includes(r.kegiatanId));
        mergedKegiatans = mergedKegiatans.filter(k => k.programId !== targetProg.id);
        mergedPrograms = mergedPrograms.filter(p => p.id !== targetProg.id);
      }
    }

    // B. Terapkan Penambahan / Pengeditan Program Lokal
    const progIdRemap = new Map();
    for (const [localProgId, upMeta] of Object.entries(d.upsertedPrograms || {})) {
      const localProg = this.state.programs.find(p => p.id === localProgId);
      if (!localProg) continue;

      const matchIdx = mergedPrograms.findIndex(p =>
        p.id === localProg.id ||
        normalizeCompareText(p.nama) === normalizeCompareText(upMeta.nama) ||
        String(p.kode) === String(localProg.kode)
      );

      if (matchIdx >= 0) {
        const cloudProgId = mergedPrograms[matchIdx].id;
        mergedPrograms[matchIdx] = {
          ...mergedPrograms[matchIdx],
          kode: localProg.kode,
          nama: localProg.nama
        };
        progIdRemap.set(localProg.id, cloudProgId);
      } else {
        mergedPrograms.push({ ...localProg });
        progIdRemap.set(localProg.id, localProg.id);
      }
    }

    // Helper mencari Program di mergedPrograms untuk suatu Kegiatan lokal
    const resolveMergedProgramId = (localProgramId) => {
      if (progIdRemap.has(localProgramId)) return progIdRemap.get(localProgramId);
      const exact = mergedPrograms.find(p => p.id === localProgramId);
      if (exact) return exact.id;
      const localProg = this.state.programs.find(p => p.id === localProgramId);
      if (localProg) {
        const byNameOrCode = mergedPrograms.find(p =>
          normalizeCompareText(p.nama) === normalizeCompareText(localProg.nama) ||
          String(p.kode) === String(localProg.kode)
        );
        if (byNameOrCode) return byNameOrCode.id;
      }
      return mergedPrograms[0]?.id || localProgramId;
    };

    // C. Terapkan Penghapusan Kegiatan Lokal
    for (const delKeg of Object.values(d.deletedKegiatans || {})) {
      const targetKeg = mergedKegiatans.find(k =>
        k.id === delKeg.id ||
        (normalizeCompareText(k.satker) === normalizeCompareText(delKeg.satker) &&
          normalizeCompareText(k.subSatker) === normalizeCompareText(delKeg.subSatker) &&
          normalizeCompareText(k.nama) === normalizeCompareText(delKeg.nama))
      );
      if (targetKeg) {
        mergedRabItems = mergedRabItems.filter(r => r.kegiatanId !== targetKeg.id);
        mergedKegiatans = mergedKegiatans.filter(k => k.id !== targetKeg.id);
      }
    }

    // D. Terapkan Penambahan / Pengeditan Kegiatan Lokal (+ Anti-Bentrok Kode Kegiatan Otomatis)
    const kegIdRemap = new Map();
    for (const [localKegId, upMeta] of Object.entries(d.upsertedKegiatans || {})) {
      const localKeg = this.state.kegiatans.find(k => k.id === localKegId);
      if (!localKeg) continue;

      const targetProgId = resolveMergedProgramId(localKeg.programId);
      const targetProg = mergedPrograms.find(p => p.id === targetProgId);

      // Cari apakah kegiatan ini sudah ada di Cloud (berdasarkan ID atau identitas sebelum diedit)
      const matchIdx = mergedKegiatans.findIndex(k =>
        k.id === localKeg.id ||
        k.id === upMeta.prevId ||
        (normalizeCompareText(k.satker) === normalizeCompareText(upMeta.prevSatker) &&
          normalizeCompareText(k.subSatker) === normalizeCompareText(upMeta.prevSubSatker) &&
          normalizeCompareText(k.nama) === normalizeCompareText(upMeta.prevNama))
      );

      if (matchIdx >= 0) {
        const cloudKeg = mergedKegiatans[matchIdx];
        const updatedKeg = {
          ...cloudKeg,
          programId: targetProgId,
          satker: localKeg.satker,
          subSatker: localKeg.subSatker,
          kode: localKeg.kode,
          nama: localKeg.nama,
          indikator: localKeg.indikator,
          sasaran: localKeg.sasaran,
          tanggalList: [...(localKeg.tanggalList || [])]
        };
        mergedKegiatans[matchIdx] = updatedKeg;
        kegIdRemap.set(localKeg.id, cloudKeg.id);

        // Sinkronkan juga dateAllocations item RAB milik kegiatan ini yang sudah diupdate di lokal
        const localKegRabs = this.state.rabItems.filter(r => r.kegiatanId === localKeg.id);
        for (const lRab of localKegRabs) {
          const cRabIdx = mergedRabItems.findIndex(cr =>
            cr.kegiatanId === cloudKeg.id &&
            normalizeCompareText(cr.itemBelanja) === normalizeCompareText(lRab.itemBelanja)
          );
          if (cRabIdx >= 0) {
            mergedRabItems[cRabIdx] = {
              ...mergedRabItems[cRabIdx],
              dateAllocations: JSON.parse(JSON.stringify(lRab.dateAllocations || []))
            };
          }
        }
      } else {
        // Kegiatan Baru ditambahkan oleh user ini:
        // Cek apakah kode kegiatan (misal "1.5") sudah terpakai oleh kegiatan user lain di Cloud pada Program yang sama!
        let finalKode = localKeg.kode;
        let finalNama = localKeg.nama;
        const siblingsInCloud = mergedKegiatans.filter(k => k.programId === targetProgId);
        const isCodeTakenByOther = siblingsInCloud.some(k =>
          String(k.kode) === String(finalKode) &&
          normalizeCompareText(k.nama) !== normalizeCompareText(finalNama)
        );

        if (isCodeTakenByOther && targetProg) {
          const maxSub = siblingsInCloud.reduce((max, k) => {
            const parts = String(k.kode || '').split('.');
            const subNum = parseInt(parts[1], 10);
            return !isNaN(subNum) && subNum > max ? subNum : max;
          }, 0);
          finalKode = `${targetProg.kode}.${Math.max(siblingsInCloud.length, maxSub) + 1}`;
          const cleanNameOnly = localKeg.nama.replace(new RegExp(`^${localKeg.kode.replace('.', '\\.')}\\.?\\s*`), '').trim();
          finalNama = `${finalKode}. ${cleanNameOnly}`;
        }

        const usedKegIds = new Set(mergedKegiatans.map(k => k.id));
        const deterministicNewId = buildDeterministicRecordId(
          'keg',
          `${finalKode}-${localKeg.satker}-${localKeg.subSatker}-${finalNama}`,
          usedKegIds
        );

        const newMergedKeg = {
          ...localKeg,
          id: deterministicNewId,
          programId: targetProgId,
          kode: finalKode,
          nama: finalNama
        };
        mergedKegiatans.push(newMergedKeg);
        kegIdRemap.set(localKeg.id, deterministicNewId);
      }
    }

    // Helper mencari Kegiatan di mergedKegiatans untuk suatu item RAB lokal
    const resolveMergedKegiatanId = (localKegId, rabMeta = null) => {
      if (kegIdRemap.has(localKegId)) return kegIdRemap.get(localKegId);
      const exact = mergedKegiatans.find(k => k.id === localKegId);
      if (exact) return exact.id;
      const localKeg = this.state.kegiatans.find(k => k.id === localKegId);
      const refSatker = localKeg?.satker || rabMeta?.satker || '';
      const refSubSatker = localKeg?.subSatker || rabMeta?.subSatker || '';
      const refNama = localKeg?.nama || rabMeta?.kegiatanNama || '';
      const refKode = localKeg?.kode || rabMeta?.kegiatanKode || '';

      const byIdentity = mergedKegiatans.find(k =>
        normalizeCompareText(k.satker) === normalizeCompareText(refSatker) &&
        normalizeCompareText(k.subSatker) === normalizeCompareText(refSubSatker) &&
        (normalizeCompareText(k.nama) === normalizeCompareText(refNama) || String(k.kode) === String(refKode))
      );
      if (byIdentity) return byIdentity.id;
      return localKegId;
    };

    // E. Terapkan Penghapusan Item RAB Lokal
    for (const delRab of Object.values(d.deletedRabItems || {})) {
      const targetKegId = resolveMergedKegiatanId(delRab.kegiatanId, delRab);
      mergedRabItems = mergedRabItems.filter(r =>
        !(r.id === delRab.id ||
          (r.kegiatanId === targetKegId &&
            normalizeCompareText(r.itemBelanja) === normalizeCompareText(delRab.itemBelanja)))
      );
    }

    // F. Terapkan Penambahan / Pengeditan Item RAB Lokal
    for (const [localRabId, upRabMeta] of Object.entries(d.upsertedRabItems || {})) {
      const localRab = this.state.rabItems.find(r => r.id === localRabId);
      if (!localRab) continue;

      const targetKegId = resolveMergedKegiatanId(localRab.kegiatanId, upRabMeta);
      const matchIdx = mergedRabItems.findIndex(r =>
        r.id === localRab.id ||
        r.id === upRabMeta.prevId ||
        (r.kegiatanId === targetKegId &&
          normalizeCompareText(r.itemBelanja) === normalizeCompareText(upRabMeta.prevItemBelanja || localRab.itemBelanja))
      );

      if (matchIdx >= 0) {
        mergedRabItems[matchIdx] = {
          ...mergedRabItems[matchIdx],
          kegiatanId: targetKegId,
          itemBelanja: localRab.itemBelanja,
          jenisBelanja: localRab.jenisBelanja,
          kuantitasKet: localRab.kuantitasKet,
          frekuensiKet: localRab.frekuensiKet,
          hargaSatuan: localRab.hargaSatuan,
          dateAllocations: JSON.parse(JSON.stringify(localRab.dateAllocations || []))
        };
      } else {
        const usedRabIds = new Set(mergedRabItems.map(r => r.id));
        const detRabId = buildDeterministicRecordId('rab', `${targetKegId}-${localRab.itemBelanja}`, usedRabIds);
        mergedRabItems.push({
          ...localRab,
          id: detRabId,
          kegiatanId: targetKegId,
          dateAllocations: JSON.parse(JSON.stringify(localRab.dateAllocations || []))
        });
      }
    }

    cloudState.programs = mergedPrograms;
    cloudState.kegiatans = mergedKegiatans;
    cloudState.rabItems = mergedRabItems;

    return {
      mergedState: cloudState,
      blockedByDeadline: false
    };
  }

  replaceStateFromCloud(newState, { clearDirty = false } = {}) {
    const { mergedState } = this.mergeCloudStateWithLocalDirty(newState);
    this.state = mergedState;

    if (clearDirty || !this.hasAnyDirtyChanges()) {
      this.clearDirtyTracker();
      this.settings.lastSyncAt = new Date().toISOString();
      this.settings.lastSyncStatus = 'synced';
      this.saveSettings(false);
      this.saveState(false);
    } else {
      // Masih ada perubahan lokal hasil merge yang perlu segera ditulis ke Google Sheets
      this.settings.lastSyncStatus = 'unsynced';
      this.saveSettings(false);
      this.saveState(false);
    }
  }

  // ============================================================================
  // MANAJEMEN USERS (ADMIN & READER)
  // ============================================================================

  getUsers() {
    this.state.master = this.state.master || {};
    if (!Array.isArray(this.state.master.users) || this.state.master.users.length === 0) {
      const dedicated = this.loadUsersFromStorage();
      if (dedicated && dedicated.users.length > 0) {
        this.state.master.users = dedicated.users;
        this.state.master.usersUpdatedAt = dedicated.usersUpdatedAt;
      } else {
        this.state.master.users = JSON.parse(JSON.stringify(DEFAULT_USERS_LIST));
      }
    }
    return this.state.master.users;
  }

  persistUsersChange() {
    const now = Date.now();
    this.state.master.usersUpdatedAt = now;
    this.saveUsersToStorage(this.state.master.users, now);
    this.saveState(true);
  }

  addUser({ namaLengkap, username, password, role }) {
    const users = this.getUsers();
    const cleanUsername = String(username || '').trim();
    if (!cleanUsername) throw new Error('Username wajib diisi');
    if (users.some(u => u.username.toLowerCase() === cleanUsername.toLowerCase())) {
      throw new Error(`Username "${cleanUsername}" sudah digunakan!`);
    }
    const newUser = {
      id: generateId('usr'),
      namaLengkap: String(namaLengkap || '').trim() || cleanUsername,
      username: cleanUsername,
      password: String(password || '').trim(),
      role: String(role || '').toLowerCase() === 'admin' ? 'admin' : 'reader',
      createdAt: new Date().toISOString().slice(0, 10)
    };
    users.push(newUser);
    this.dirtyTracker.upsertedUsers[newUser.id] = { id: newUser.id, username: newUser.username };
    this.dirtyTracker.lastModifiedAt = Date.now();
    this.saveDirtyTracker();
    this.persistUsersChange();
    return newUser;
  }

  updateUser(id, { namaLengkap, username, password, role }) {
    const users = this.getUsers();
    const idx = users.findIndex(u => u.id === id);
    if (idx === -1) throw new Error('User tidak ditemukan');
    const prevUsername = users[idx].username;
    const cleanUsername = String(username || users[idx].username).trim();
    if (users.some(u => u.id !== id && u.username.toLowerCase() === cleanUsername.toLowerCase())) {
      throw new Error(`Username "${cleanUsername}" sudah digunakan oleh user lain!`);
    }
    const nextRole = String(role || '').toLowerCase() === 'admin' ? 'admin' : 'reader';
    // Cegah mengubah satu-satunya admin menjadi reader
    if (users[idx].role === 'admin' && nextRole !== 'admin') {
      const adminCount = users.filter(u => u.role === 'admin').length;
      if (adminCount <= 1) {
        throw new Error('Minimal harus ada 1 user kategori Admin! Tambahkan Admin lain terlebih dahulu sebelum mengubah akun ini menjadi Reader.');
      }
    }
    users[idx] = {
      ...users[idx],
      namaLengkap: String(namaLengkap || users[idx].namaLengkap).trim(),
      username: cleanUsername,
      password: password !== undefined && String(password).trim() !== '' ? String(password).trim() : users[idx].password,
      role: nextRole
    };
    if (this.currentUser && this.currentUser.id === id) {
      this.saveAuthSession(users[idx]);
    }
    this.dirtyTracker.upsertedUsers[id] = { id, username: cleanUsername, prevUsername };
    this.dirtyTracker.lastModifiedAt = Date.now();
    this.saveDirtyTracker();
    this.persistUsersChange();
    return users[idx];
  }

  deleteUser(id) {
    const users = this.getUsers();
    const target = users.find(u => u.id === id);
    if (!target) return;
    if (target.role === 'admin') {
      const adminCount = users.filter(u => u.role === 'admin').length;
      if (adminCount <= 1) {
        throw new Error('Tidak dapat menghapus satu-satunya akun Admin!');
      }
    }
    delete this.dirtyTracker.upsertedUsers[id];
    this.dirtyTracker.deletedUsers[id] = { id, username: target.username };
    this.dirtyTracker.lastModifiedAt = Date.now();
    this.saveDirtyTracker();
    this.state.master.users = users.filter(u => u.id !== id);
    this.persistUsersChange();
  }

  // ============================================================================
  // GETTERS & KALKULASI OTOMATIS (REKAP SETAHUN & DETAIL PER WAKTU PELAKSANAAN)
  // ============================================================================

  getSatkerList(kepengurusan = '') {
    const all = this.state.master.satkerList || [];
    if (!kepengurusan) return all;
    return all.filter(s => this.getKepengurusanBySatker(s.nama) === kepengurusan);
  }

  /**
   * Menentukan Kepengurusan ("Putra" atau "Putri") berdasarkan nama Satuan Kerja:
   * - Wilayah Syekh Jumadil Kubro (01) -> Putra
   * - Wilayah Az-Zainiyah (02) & Wilayah Al-Hasyimiyah (03) -> Putri
   * - Selain itu dilihat dari kata "Putra" atau "Putri" pada nama Satuan Kerja
   */
  getKepengurusanBySatker(satkerNama) {
    if (!satkerNama) return '';
    const found = (this.state.master.satkerList || []).find(s => s.nama === satkerNama);
    if (found && found.kepengurusan) return found.kepengurusan;

    const lower = String(satkerNama).toLowerCase();
    if (lower.includes('jumadil kubro') || lower.includes('(01)') || lower.includes('putra')) {
      return 'Putra';
    }
    if (lower.includes('zainiyah') || lower.includes('(02)') || lower.includes('hasyimiyah') || lower.includes('(03)') || lower.includes('putri')) {
      return 'Putri';
    }
    return '';
  }

  getSubSatkerList(satkerNama, kepengurusan = '') {
    const satkers = this.getSatkerList(kepengurusan);
    if (!satkerNama) {
      return satkers.flatMap(s => s.subSatkers);
    }
    const found = satkers.find(s => s.nama === satkerNama);
    return found ? found.subSatkers : [];
  }

  getParentSatkerBySubSatker(subSatkerNama) {
    if (!subSatkerNama) return null;
    const target = normalizeCompareText(subSatkerNama);
    return (this.state.master.satkerList || []).find(s =>
      Array.isArray(s.subSatkers) && s.subSatkers.some(sub => normalizeCompareText(sub) === target)
    ) || null;
  }

  countKegiatansBySatker(satkerNama) {
    const target = normalizeCompareText(satkerNama);
    return (this.state.kegiatans || []).filter(k => normalizeCompareText(k.satker) === target).length;
  }

  countKegiatansBySubSatker(satkerNama, subSatkerNama) {
    const targetSatker = normalizeCompareText(satkerNama);
    const targetSub = normalizeCompareText(subSatkerNama);
    return (this.state.kegiatans || []).filter(k =>
      normalizeCompareText(k.satker) === targetSatker &&
      normalizeCompareText(k.subSatker) === targetSub
    ).length;
  }

  // ============================================================================
  // MUTATIONS: MASTER SATUAN KERJA & SUB SATUAN KERJA (EDITABLE + CASCADE RENAME)
  // ============================================================================

  persistSatkerChange() {
    const now = Date.now();
    this.state.master.satkerUpdatedAt = now;
    this.dirtyTracker.satkerModified = true;
    this.dirtyTracker.lastModifiedAt = now;
    this.saveDirtyTracker();
    this.saveSatkerToStorage(this.state.master.satkerList, now);
    this.saveState(true);
  }

  addSatker({ nama, kepengurusan = 'Putra', subSatkers = [] }) {
    const list = this.state.master.satkerList || [];
    const cleanNama = String(nama || '').trim();
    if (!cleanNama) throw new Error('Nama Satuan Kerja wajib diisi!');
    if (list.some(s => normalizeCompareText(s.nama) === normalizeCompareText(cleanNama))) {
      throw new Error(`Satuan Kerja "${cleanNama}" sudah terdaftar!`);
    }
    const cleanSubs = [...new Set(
      (Array.isArray(subSatkers) ? subSatkers : [])
        .map(x => String(x || '').trim())
        .filter(Boolean)
    )];
    if (cleanSubs.length === 0) {
      cleanSubs.push(cleanNama);
    }
    const usedIds = new Set(list.map(s => s.id));
    const newSatker = {
      id: buildDeterministicRecordId('satker', cleanNama, usedIds),
      nama: cleanNama,
      kepengurusan: kepengurusan === 'Putri' ? 'Putri' : 'Putra',
      subSatkers: cleanSubs
    };
    list.push(newSatker);
    this.state.master.satkerList = list;
    this.persistSatkerChange();
    return newSatker;
  }

  updateSatker(satkerId, { nama, kepengurusan }) {
    const list = this.state.master.satkerList || [];
    const idx = list.findIndex(s => s.id === satkerId);
    if (idx === -1) throw new Error('Satuan Kerja tidak ditemukan!');

    const oldSatker = list[idx];
    const cleanNama = String(nama !== undefined ? nama : oldSatker.nama).trim();
    if (!cleanNama) throw new Error('Nama Satuan Kerja wajib diisi!');
    if (list.some((s, i) => i !== idx && normalizeCompareText(s.nama) === normalizeCompareText(cleanNama))) {
      throw new Error(`Satuan Kerja "${cleanNama}" sudah digunakan!`);
    }

    const nextKep = kepengurusan === 'Putri' ? 'Putri' : 'Putra';
    const oldNama = oldSatker.nama;

    list[idx] = {
      ...oldSatker,
      nama: cleanNama,
      kepengurusan: nextKep
    };

    // Cascade Rename: perbarui seluruh Kegiatan DPPK yang memakai nama Satuan Kerja lama
    if (oldNama !== cleanNama) {
      this.state.kegiatans.forEach(keg => {
        if (keg.satker === oldNama) {
          const prevKeg = { ...keg };
          keg.satker = cleanNama;
          this.markKegiatanUpserted(keg, prevKeg);
        }
      });
    }

    this.persistSatkerChange();
    return list[idx];
  }

  deleteSatker(satkerId) {
    const list = this.state.master.satkerList || [];
    const target = list.find(s => s.id === satkerId);
    if (!target) return;
    if (list.length <= 1) {
      throw new Error('Minimal harus tersisa 1 Satuan Kerja di Master Data!');
    }
    const usedCount = this.countKegiatansBySatker(target.nama);
    if (usedCount > 0) {
      throw new Error(`Satuan Kerja "${target.nama}" tidak dapat dihapus karena masih digunakan oleh ${usedCount} Kegiatan di DPPK!`);
    }
    this.state.master.satkerList = list.filter(s => s.id !== satkerId);
    this.persistSatkerChange();
  }

  addSubSatker(satkerId, subNama) {
    const list = this.state.master.satkerList || [];
    const target = list.find(s => s.id === satkerId);
    if (!target) throw new Error('Satuan Kerja induk tidak ditemukan!');

    const cleanSub = String(subNama || '').trim();
    if (!cleanSub) throw new Error('Nama Sub Satuan Kerja wajib diisi!');
    target.subSatkers = Array.isArray(target.subSatkers) ? target.subSatkers : [];
    if (target.subSatkers.some(sub => normalizeCompareText(sub) === normalizeCompareText(cleanSub))) {
      throw new Error(`Sub Satuan Kerja "${cleanSub}" sudah ada di dalam ${target.nama}!`);
    }
    target.subSatkers.push(cleanSub);
    this.persistSatkerChange();
    return cleanSub;
  }

  updateSubSatker(satkerId, oldSubNama, newSubNama) {
    const list = this.state.master.satkerList || [];
    const target = list.find(s => s.id === satkerId);
    if (!target) throw new Error('Satuan Kerja induk tidak ditemukan!');

    const cleanNew = String(newSubNama || '').trim();
    if (!cleanNew) throw new Error('Nama Sub Satuan Kerja wajib diisi!');
    target.subSatkers = Array.isArray(target.subSatkers) ? target.subSatkers : [];
    const subIdx = target.subSatkers.findIndex(sub => sub === oldSubNama);
    if (subIdx === -1) throw new Error('Sub Satuan Kerja tidak ditemukan!');
    if (target.subSatkers.some((sub, i) => i !== subIdx && normalizeCompareText(sub) === normalizeCompareText(cleanNew))) {
      throw new Error(`Sub Satuan Kerja "${cleanNew}" sudah terdaftar di dalam ${target.nama}!`);
    }

    target.subSatkers[subIdx] = cleanNew;

    // Cascade Rename: perbarui seluruh Kegiatan DPPK yang memakai Sub Satuan Kerja lama
    if (oldSubNama !== cleanNew) {
      this.state.kegiatans.forEach(keg => {
        if (keg.satker === target.nama && keg.subSatker === oldSubNama) {
          const prevKeg = { ...keg };
          keg.subSatker = cleanNew;
          this.markKegiatanUpserted(keg, prevKeg);
        }
      });
    }

    this.persistSatkerChange();
    return cleanNew;
  }

  deleteSubSatker(satkerId, subNama) {
    const list = this.state.master.satkerList || [];
    const target = list.find(s => s.id === satkerId);
    if (!target) return;
    target.subSatkers = Array.isArray(target.subSatkers) ? target.subSatkers : [];
    if (target.subSatkers.length <= 1) {
      throw new Error(`Satuan Kerja "${target.nama}" minimal harus memiliki 1 Sub Satuan Kerja!`);
    }
    const usedCount = this.countKegiatansBySubSatker(target.nama, subNama);
    if (usedCount > 0) {
      throw new Error(`Sub Satuan Kerja "${subNama}" tidak dapat dihapus karena masih digunakan oleh ${usedCount} Kegiatan di DPPK!`);
    }
    target.subSatkers = target.subSatkers.filter(sub => sub !== subNama);
    this.persistSatkerChange();
  }

  getKatalogList() {
    if (!Array.isArray(this.state.master.katalogSheet) || this.state.master.katalogSheet.length === 0) {
      const savedKat = this.loadKatalogFromStorage();
      if (savedKat && Array.isArray(savedKat.items) && savedKat.items.length > 0) {
        this.state.master.katalogSheet = savedKat.items;
      } else {
        this.state.master.katalogSheet = this.applyKatalogCustomOps(
          JSON.parse(JSON.stringify(KATALOG_SHEET_DATA)),
          this.state.master.katalogCustomOps
        );
      }
    }
    return this.state.master.katalogSheet;
  }

  getKatalogSatuanOptions() {
    const base = this.state.master.satuanKuantitas || ['Orang', 'Unit', 'Pcs', 'Paket', 'Set', 'Lembar', 'Kotak'];
    const fromKat = this.getKatalogList().map(k => String(k.satuanDefault || '').trim()).filter(Boolean);
    return [...new Set([...base, ...fromKat])].sort((a, b) => a.localeCompare(b, 'id'));
  }

  loadKatalogFromStorage() {
    try {
      const raw = localStorage.getItem(APP_CONFIG.storageKeys.katalog);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.items) && parsed.items.length > 0) {
          return parsed;
        }
      }
    } catch (e) { }
    return null;
  }

  saveKatalogToStorage(items) {
    try {
      localStorage.setItem(
        APP_CONFIG.storageKeys.katalog,
        JSON.stringify({
          items,
          updatedAt: Date.now()
        })
      );
    } catch (e) { }
  }

  applyKatalogCustomOps(baseItems, ops) {
    if (!ops || typeof ops !== 'object') return baseItems;
    const deletedSet = new Set((ops.deleted || []).map(n => Number(n)));
    const editedMap = ops.edited || {};
    const addedList = Array.isArray(ops.added) ? ops.added : [];

    let list = baseItems
      .filter(it => !deletedSet.has(Number(it.no)))
      .map(it => {
        if (editedMap[it.no]) {
          return { ...it, ...editedMap[it.no], no: Number(it.no) };
        }
        return it;
      });

    const existingNos = new Set(list.map(it => Number(it.no)));
    for (const addIt of addedList) {
      if (!deletedSet.has(Number(addIt.no)) && !existingNos.has(Number(addIt.no))) {
        const finalAdd = editedMap[addIt.no] ? { ...addIt, ...editedMap[addIt.no] } : addIt;
        list.push(finalAdd);
        existingNos.add(Number(finalAdd.no));
      }
    }
    return list;
  }

  setKatalogSheet(items) {
    if (Array.isArray(items) && items.length > 0) {
      const merged = this.applyKatalogCustomOps(items, this.state.master.katalogCustomOps);
      this.state.master.katalogSheet = merged;
      this.saveKatalogToStorage(merged);
      this.saveState(false);
    }
  }

  ensureKatalogCustomOps() {
    this.state.master = this.state.master || {};
    if (!this.state.master.katalogCustomOps || typeof this.state.master.katalogCustomOps !== 'object') {
      this.state.master.katalogCustomOps = {
        updatedAt: Date.now(),
        added: [],
        edited: {},
        deleted: []
      };
    }
    return this.state.master.katalogCustomOps;
  }

  addKatalogSheetItem({ nama, jenis, satuanDefault, hargaDefault, maksBiaya }) {
    const list = this.getKatalogList();
    const cleanNama = String(nama || '').trim();
    if (!cleanNama) throw new Error('Nama Barang & Jasa wajib diisi!');
    if (list.some(it => String(it.nama || '').trim().toLowerCase() === cleanNama.toLowerCase())) {
      throw new Error(`Item "${cleanNama}" sudah terdaftar di Katalog!`);
    }

    const maxNo = list.reduce((max, it) => {
      const n = Number(it.no) || 0;
      return n > max ? n : max;
    }, 0);
    const nextNo = maxNo + 1;
    const harga = Math.max(0, Number(hargaDefault) || 0);
    const maks = Math.max(harga, Number(maksBiaya) || harga);

    const newItem = {
      no: nextNo,
      nama: cleanNama,
      jenis: jenis === 'Jasa' ? 'Jasa' : 'Barang',
      satuanDefault: String(satuanDefault || 'Unit').trim() || 'Unit',
      hargaDefault: harga,
      maksBiaya: maks
    };

    list.unshift(newItem);
    const ops = this.ensureKatalogCustomOps();
    ops.updatedAt = Date.now();
    ops.added = Array.isArray(ops.added) ? ops.added : [];
    ops.added.push(newItem);
    this.dirtyTracker.katalogModified = true;
    this.dirtyTracker.lastModifiedAt = Date.now();
    this.saveDirtyTracker();

    this.state.master.katalogSheet = list;
    this.saveKatalogToStorage(list);
    this.saveState(true);
    return newItem;
  }

  updateKatalogSheetItem(targetNo, { nama, jenis, satuanDefault, hargaDefault, maksBiaya }) {
    const list = this.getKatalogList();
    const numNo = Number(targetNo);
    const idx = list.findIndex(it => Number(it.no) === numNo);
    if (idx === -1) throw new Error('Item Katalog tidak ditemukan!');

    const cleanNama = String(nama || list[idx].nama).trim();
    if (!cleanNama) throw new Error('Nama Barang & Jasa wajib diisi!');
    if (list.some((it, i) => i !== idx && String(it.nama || '').trim().toLowerCase() === cleanNama.toLowerCase())) {
      throw new Error(`Nama item "${cleanNama}" sudah digunakan oleh item katalog lain!`);
    }

    const harga = Math.max(0, Number(hargaDefault) || 0);
    const maks = Math.max(harga, Number(maksBiaya) || harga);

    const updatedItem = {
      ...list[idx],
      no: numNo,
      nama: cleanNama,
      jenis: jenis === 'Jasa' ? 'Jasa' : 'Barang',
      satuanDefault: String(satuanDefault || list[idx].satuanDefault || 'Unit').trim(),
      hargaDefault: harga,
      maksBiaya: maks
    };

    list[idx] = updatedItem;
    const ops = this.ensureKatalogCustomOps();
    ops.updatedAt = Date.now();
    ops.edited = ops.edited || {};
    ops.edited[numNo] = updatedItem;
    this.dirtyTracker.katalogModified = true;
    this.dirtyTracker.lastModifiedAt = Date.now();
    this.saveDirtyTracker();

    this.state.master.katalogSheet = list;
    this.saveKatalogToStorage(list);
    this.saveState(true);
    return updatedItem;
  }

  deleteKatalogSheetItem(targetNo) {
    const list = this.getKatalogList();
    const numNo = Number(targetNo);
    const filtered = list.filter(it => Number(it.no) !== numNo);

    const ops = this.ensureKatalogCustomOps();
    ops.updatedAt = Date.now();
    ops.deleted = Array.isArray(ops.deleted) ? ops.deleted : [];
    if (!ops.deleted.includes(numNo)) {
      ops.deleted.push(numNo);
    }
    if (ops.edited && ops.edited[numNo]) {
      delete ops.edited[numNo];
    }
    if (Array.isArray(ops.added)) {
      ops.added = ops.added.filter(it => Number(it.no) !== numNo);
    }
    this.dirtyTracker.katalogModified = true;
    this.dirtyTracker.lastModifiedAt = Date.now();
    this.saveDirtyTracker();

    this.state.master.katalogSheet = filtered;
    this.saveKatalogToStorage(filtered);
    this.saveState(true);
  }

  /**
   * Menormalkan `dateAllocations` pada item RAB terhadap daftar tanggal kegiatan di DPPK
   */
  normalizeDateAllocations(item, kegiatan) {
    const kegDates = kegiatan && Array.isArray(kegiatan.tanggalList) ? kegiatan.tanggalList : [];
    const defaultQty = Number(item.kuantitasJml) || 1;

    if (Array.isArray(item.dateAllocations) && item.dateAllocations.length > 0) {
      // Sinkronkan dengan tanggal kegiatan saat ini
      if (kegDates.length === 0) return item.dateAllocations;
      const mapByDate = new Map(item.dateAllocations.map(a => [a.date, a]));
      return kegDates.map(d => {
        if (mapByDate.has(d)) {
          const existing = mapByDate.get(d);
          return {
            date: d,
            enabled: Boolean(existing.enabled),
            qty: Number(existing.qty) || 0
          };
        }
        return { date: d, enabled: false, qty: defaultQty };
      });
    }

    // Fallback konversi dari format lama (selectedDates + kuantitasJml)
    const selected = Array.isArray(item.selectedDates) ? item.selectedDates : kegDates;
    if (kegDates.length > 0) {
      return kegDates.map(d => ({
        date: d,
        enabled: selected.includes(d),
        qty: defaultQty
      }));
    }

    return [{ date: '2027-01-10', enabled: true, qty: defaultQty }];
  }

  /**
   * Menghitung Rekap Setahun & Rincian per Tanggal untuk 1 Item Belanja RAB
   */
  computeRabItem(item) {
    const keg = this.state.kegiatans.find(k => k.id === item.kegiatanId);
    const prog = keg ? this.state.programs.find(p => p.id === keg.programId) : null;
    const allocations = this.normalizeDateAllocations(item, keg);
    const activeAllocations = allocations.filter(a => a.enabled && Number(a.qty) > 0);

    const hargaSatuan = Number(item.hargaSatuan) || 0;
    const qtySetahun = activeAllocations.reduce((sum, a) => sum + (Number(a.qty) || 0), 0);
    const frekuensiAktif = activeAllocations.length;
    const totalSetahun = qtySetahun * hargaSatuan;

    // Cek apakah kuantitas sama di semua tanggal aktif
    const uniqueQtys = [...new Set(activeAllocations.map(a => Number(a.qty)))];
    const isUniformQty = uniqueQtys.length <= 1;
    const displayQtyPerExec = isUniformQty ? (uniqueQtys[0] || 0) : qtySetahun;
    const displayFrekuensi = isUniformQty ? frekuensiAktif : 1;

    // Format daftar tanggal aktif menjadi satu kolom ("15 April 2027, 15 Agustus 2027, 15 Oktober 2027")
    const activeDateStrings = activeAllocations.map(a => formatDateIndo(a.date, false));
    const tanggalGabungan = activeDateStrings.join(', ');

    return {
      ...item,
      jenisBelanja: item.jenisBelanja || 'Barang',
      kuantitasKet: item.kuantitasKet || 'Orang',
      frekuensiKet: item.frekuensiKet || 'Kali',
      dateAllocations: allocations,
      activeAllocations,
      tanggalGabungan,
      kuantitasJml: displayQtyPerExec,
      frekuensiJml: displayFrekuensi,
      frekuensiRealCount: frekuensiAktif,
      qtySetahun,
      volume: qtySetahun,
      hargaSatuan,
      totalSetahun,
      jumlah: totalSetahun,
      isUniformQty,
      satker: keg ? keg.satker : '',
      subSatker: keg ? keg.subSatker : '',
      programId: prog ? prog.id : '',
      programNama: prog ? prog.nama : '',
      kegiatanNama: keg ? keg.nama : '',
      kegiatanKode: keg ? keg.kode : ''
    };
  }

  getRabItemsByKegiatan(kegiatanId) {
    return this.state.rabItems
      .filter(r => r.kegiatanId === kegiatanId)
      .map(r => this.computeRabItem(r));
  }

  getAllComputedRabItems() {
    return this.state.rabItems.map(r => this.computeRabItem(r));
  }

  /**
   * Menghitung total Anggaran Setahun suatu Kegiatan dari seluruh item RAB-nya
   */
  getAnggaranKegiatan(kegiatanId) {
    const items = this.getRabItemsByKegiatan(kegiatanId);
    return items.reduce((sum, item) => sum + item.totalSetahun, 0);
  }

  /**
   * Menghitung total Anggaran suatu Program dari seluruh Kegiatan di bawahnya
   */
  getAnggaranProgram(programId) {
    const kegiatans = this.state.kegiatans.filter(k => k.programId === programId);
    return kegiatans.reduce((sum, k) => sum + this.getAnggaranKegiatan(k.id), 0);
  }

  /**
   * Menghitung Grand Total seluruh Anggaran di DPPK / RAB
   */
  getGrandTotalAnggaran() {
    return this.state.rabItems.reduce((sum, r) => sum + this.computeRabItem(r).totalSetahun, 0);
  }

  // ============================================================================
  // MUTATIONS: PROGRAM & KEGIATAN (DPPK)
  // Program berdiri sebagai payung (Kode & Nama Program) yang bisa digunakan
  // oleh berbagai Satuan Kerja & Sub Satuan Kerja.
  // Satuan Kerja & Sub Satuan Kerja melekat pada masing-masing Kegiatan.
  // ============================================================================

  /**
   * Mengecek apakah nama Program sudah terdaftar (mengabaikan nomor urut awalan, huruf besar/kecil, dan spasi ganda)
   */
  findDuplicateProgramByName(rawNama, excludeId = null) {
    const cleanTarget = normalizeCompareText(String(rawNama || '').replace(/^\d+\.?\s*/, ''));
    if (!cleanTarget) return null;
    return this.state.programs.find(p => {
      if (excludeId && p.id === excludeId) return false;
      const existingClean = normalizeCompareText(String(p.nama || '').replace(/^\d+\.?\s*/, ''));
      return existingClean === cleanTarget;
    }) || null;
  }

  addProgram({ kode, nama }) {
    this.assertDppkRabEditable();
    const dup = this.findDuplicateProgramByName(nama);
    if (dup) {
      throw new Error(`Nama Program sudah terdaftar sebagai "${dup.nama}". Tidak boleh ada nama program duplikat!`);
    }
    const cleanKode = String(kode || (this.state.programs.length + 1)).trim();
    const formattedNama = nama.startsWith(cleanKode) ? nama : `${cleanKode}. ${nama}`;
    const usedIds = new Set(this.state.programs.map(p => p.id));
    const newProg = {
      id: buildDeterministicRecordId('prog', `${cleanKode}-${formattedNama}`, usedIds),
      kode: cleanKode,
      nama: formattedNama
    };
    this.state.programs.push(newProg);
    this.markProgramUpserted(newProg);
    this.saveState();
    return newProg;
  }

  updateProgram(id, { kode, nama }) {
    this.assertDppkRabEditable();
    const idx = this.state.programs.findIndex(p => p.id === id);
    if (idx === -1) return null;
    const oldProg = this.state.programs[idx];
    const nextNama = nama || oldProg.nama;
    const dup = this.findDuplicateProgramByName(nextNama, id);
    if (dup) {
      throw new Error(`Nama Program sudah digunakan oleh "${dup.nama}". Tidak boleh ada nama program duplikat!`);
    }
    const cleanKode = String(kode || oldProg.kode).trim();
    this.state.programs[idx] = {
      ...oldProg,
      kode: cleanKode,
      nama: nextNama
    };
    this.markProgramUpserted(this.state.programs[idx]);
    this.saveState();
    return this.state.programs[idx];
  }

  deleteProgram(id) {
    this.assertDppkRabEditable();
    const targetProg = this.state.programs.find(p => p.id === id);
    const childKegs = this.state.kegiatans.filter(k => k.programId === id);
    const kegIds = childKegs.map(k => k.id);
    const childRabs = this.state.rabItems.filter(r => kegIds.includes(r.kegiatanId));

    for (const r of childRabs) this.markRabItemDeleted(r);
    for (const k of childKegs) this.markKegiatanDeleted(k);
    if (targetProg) this.markProgramDeleted(targetProg);

    this.state.rabItems = this.state.rabItems.filter(r => !kegIds.includes(r.kegiatanId));
    this.state.kegiatans = this.state.kegiatans.filter(k => k.programId !== id);
    this.state.programs = this.state.programs.filter(p => p.id !== id);
    this.saveState();
  }

  addKegiatan({ programId, satker, subSatker, kode, nama, indikator, sasaran, tanggalList }) {
    this.assertDppkRabEditable();
    const prog = this.state.programs.find(p => p.id === programId);
    if (!prog) throw new Error('Program induk tidak ditemukan');

    const siblingCount = this.state.kegiatans.filter(k => k.programId === programId).length;
    const cleanKode = String(kode || `${prog.kode}.${siblingCount + 1}`).trim();
    const formattedNama = nama.startsWith(cleanKode) ? nama : `${cleanKode}. ${nama}`;
    const sortedDates = [...new Set(tanggalList || [])].sort();
    const usedIds = new Set(this.state.kegiatans.map(k => k.id));

    const newKeg = {
      id: buildDeterministicRecordId('keg', `${cleanKode}-${satker || ''}-${subSatker || ''}-${formattedNama}`, usedIds),
      programId,
      kode: cleanKode,
      satker: satker || '',
      subSatker: subSatker || '',
      nama: formattedNama,
      indikator: indikator || '',
      sasaran: sasaran || '',
      tanggalList: sortedDates
    };
    this.state.kegiatans.push(newKeg);
    this.markKegiatanUpserted(newKeg);
    this.saveState();
    return newKeg;
  }

  updateKegiatan(id, { programId, satker, subSatker, kode, nama, indikator, sasaran, tanggalList, dateEntries }) {
    this.assertDppkRabEditable();
    const idx = this.state.kegiatans.findIndex(k => k.id === id);
    if (idx === -1) return null;
    const oldKeg = this.state.kegiatans[idx];
    const oldDates = Array.isArray(oldKeg.tanggalList) ? [...oldKeg.tanggalList] : [];
    const prog = this.state.programs.find(p => p.id === (programId || oldKeg.programId));
    const sortedDates = Array.isArray(tanggalList) ? [...new Set(tanggalList)].sort() : oldDates;

    // Peta relasi tanggal baru -> tanggal lama (origDate) untuk membedakan:
    // 1. Mengedit tanggal yang sudah ada (origDate !== null -> warisi status centang & kuantitas RAB lama)
    // 2. Menambah tanggal baru (origDate === null -> otomatis non-aktif / enabled: false pada RAB lama)
    const editedFromMap = new Map();
    const explicitlyAddedDates = new Set();

    if (Array.isArray(dateEntries) && dateEntries.length > 0) {
      for (const entry of dateEntries) {
        if (!entry || !entry.date) continue;
        if (entry.origDate) {
          editedFromMap.set(entry.date, entry.origDate);
        } else {
          explicitlyAddedDates.add(entry.date);
        }
      }
    } else {
      // Fallback jika dateEntries tidak dikirim: pasangkan tanggal lama yang berubah 1-ke-1
      const keptSet = new Set(sortedDates.filter(d => oldDates.includes(d)));
      const removedOld = oldDates.filter(d => !keptSet.has(d));
      const changedNew = sortedDates.filter(d => !keptSet.has(d));
      for (const d of keptSet) {
        editedFromMap.set(d, d);
      }
      const pairCount = Math.min(removedOld.length, changedNew.length);
      for (let i = 0; i < pairCount; i++) {
        editedFromMap.set(changedNew[i], removedOld[i]);
      }
    }

    this.state.rabItems.forEach(rab => {
      if (rab.kegiatanId === id) {
        // Normalkan alokasi lama terhadap oldKeg sebelum tanggal kegiatan diubah
        const oldAlloc = this.normalizeDateAllocations(rab, oldKeg);
        const defaultQty = oldAlloc.find(a => a.enabled)?.qty || Number(rab.kuantitasJml) || 1;
        const oldMap = new Map(oldAlloc.map(a => [a.date, a]));

        rab.dateAllocations = sortedDates.map(d => {
          // Jika tanggal d berasal dari tanggal lama (baik tidak berubah maupun diedit ke tanggal baru):
          if (editedFromMap.has(d)) {
            const origDate = editedFromMap.get(d);
            if (oldMap.has(origDate)) {
              const origAlloc = oldMap.get(origDate);
              return {
                date: d,
                enabled: Boolean(origAlloc.enabled),
                qty: Number(origAlloc.qty) || defaultQty
              };
            }
          }
          // Jika tidak ditandai sebagai tanggal baru dan ada di oldMap:
          if (!explicitlyAddedDates.has(d) && oldMap.has(d)) {
            const existingAlloc = oldMap.get(d);
            return {
              date: d,
              enabled: Boolean(existingAlloc.enabled),
              qty: Number(existingAlloc.qty) || defaultQty
            };
          }
          // Jika benar-benar tanggal baru yang ditambahkan (+ Tambah Tanggal Ini):
          return { date: d, enabled: false, qty: defaultQty };
        });
      }
    });

    this.state.kegiatans[idx] = {
      ...oldKeg,
      programId: prog ? prog.id : oldKeg.programId,
      satker: satker !== undefined ? satker : oldKeg.satker,
      subSatker: subSatker !== undefined ? subSatker : oldKeg.subSatker,
      kode: kode !== undefined ? String(kode).trim() : oldKeg.kode,
      nama: nama !== undefined ? nama : oldKeg.nama,
      indikator: indikator !== undefined ? indikator : oldKeg.indikator,
      sasaran: sasaran !== undefined ? sasaran : oldKeg.sasaran,
      tanggalList: sortedDates
    };

    this.markKegiatanUpserted(this.state.kegiatans[idx], oldKeg);
    this.saveState();
    return this.state.kegiatans[idx];
  }

  deleteKegiatan(id) {
    this.assertDppkRabEditable();
    const targetKeg = this.state.kegiatans.find(k => k.id === id);
    const childRabs = this.state.rabItems.filter(r => r.kegiatanId === id);
    for (const r of childRabs) this.markRabItemDeleted(r);
    if (targetKeg) this.markKegiatanDeleted(targetKeg);

    this.state.rabItems = this.state.rabItems.filter(r => r.kegiatanId !== id);
    this.state.kegiatans = this.state.kegiatans.filter(k => k.id !== id);
    this.saveState();
  }

  // ============================================================================
  // MUTATIONS: ITEM RAB (DENGAN ALOKASI KUANTITAS PER TANGGAL PELAKSANAAN)
  // ============================================================================

  addRabItem(payload) {
    this.assertDppkRabEditable();
    const keg = this.state.kegiatans.find(k => k.id === payload.kegiatanId);
    const kegDates = keg ? keg.tanggalList : [];
    const defaultQty = Number(payload.kuantitasJml) || 1;

    const dateAllocations = Array.isArray(payload.dateAllocations)
      ? payload.dateAllocations.map(a => ({
        date: a.date,
        enabled: Boolean(a.enabled),
        qty: Number(a.qty) || 0
      }))
      : kegDates.map(d => ({ date: d, enabled: true, qty: defaultQty }));

    const usedIds = new Set(this.state.rabItems.map(r => r.id));
    const newItem = {
      id: buildDeterministicRecordId('rab', `${payload.kegiatanId}-${payload.itemBelanja || 'item'}`, usedIds),
      kegiatanId: payload.kegiatanId,
      itemBelanja: payload.itemBelanja || '',
      jenisBelanja: payload.jenisBelanja || 'Pembelian',
      kuantitasKet: payload.kuantitasKet || 'Orang',
      frekuensiKet: payload.frekuensiKet || 'Kali',
      hargaSatuan: Number(payload.hargaSatuan) || 0,
      dateAllocations
    };
    this.state.rabItems.push(newItem);
    this.markRabItemUpserted(newItem);
    this.saveState();
    return newItem;
  }

  updateRabItem(id, payload) {
    this.assertDppkRabEditable();
    const idx = this.state.rabItems.findIndex(r => r.id === id);
    if (idx === -1) return null;
    const oldItem = this.state.rabItems[idx];

    const dateAllocations = Array.isArray(payload.dateAllocations)
      ? payload.dateAllocations.map(a => ({
        date: a.date,
        enabled: Boolean(a.enabled),
        qty: Number(a.qty) || 0
      }))
      : oldItem.dateAllocations;

    this.state.rabItems[idx] = {
      ...oldItem,
      kegiatanId: payload.kegiatanId || oldItem.kegiatanId,
      itemBelanja: payload.itemBelanja !== undefined ? payload.itemBelanja : oldItem.itemBelanja,
      jenisBelanja: payload.jenisBelanja !== undefined ? payload.jenisBelanja : (oldItem.jenisBelanja || 'Pembelian'),
      kuantitasKet: payload.kuantitasKet !== undefined ? payload.kuantitasKet : oldItem.kuantitasKet,
      frekuensiKet: payload.frekuensiKet !== undefined ? payload.frekuensiKet : oldItem.frekuensiKet,
      hargaSatuan: payload.hargaSatuan !== undefined ? Number(payload.hargaSatuan) : oldItem.hargaSatuan,
      dateAllocations
    };
    this.markRabItemUpserted(this.state.rabItems[idx], oldItem);
    this.saveState();
    return this.state.rabItems[idx];
  }

  deleteRabItem(id) {
    this.assertDppkRabEditable();
    const targetRab = this.state.rabItems.find(r => r.id === id);
    if (targetRab) this.markRabItemDeleted(targetRab);
    this.state.rabItems = this.state.rabItems.filter(r => r.id !== id);
    this.saveState();
  }

  /**
   * Mengubah atau menghapus kuantitas item RAB pada 1 tanggal pelaksanaan spesifik
   * langsung dari kartu biru "Detail Per Waktu Pelaksanaan"
   */
  updateRabItemDateAllocation(rabId, targetDate, { enabled, qty }) {
    this.assertDppkRabEditable();
    const item = this.state.rabItems.find(r => r.id === rabId);
    if (!item) return;
    const keg = this.state.kegiatans.find(k => k.id === item.kegiatanId);
    const allocations = this.normalizeDateAllocations(item, keg);
    item.dateAllocations = allocations.map(a => {
      if (a.date === targetDate) {
        return {
          date: a.date,
          enabled: enabled !== undefined ? Boolean(enabled) : a.enabled,
          qty: qty !== undefined ? Number(qty) : a.qty
        };
      }
      return a;
    });
    this.markRabItemUpserted(item);
    this.saveState();
  }

  // ============================================================================
  // MUTATIONS: KATALOG ITEM BELANJA
  // ============================================================================

  addKatalogItem({ nama, satuanDefault, hargaDefault }) {
    const clean = String(nama || '').trim();
    if (!clean) return;
    const idx = this.state.master.katalogItemBelanja.findIndex(k => k.nama.toLowerCase() === clean.toLowerCase());
    const item = {
      nama: clean,
      satuanDefault: satuanDefault || 'Orang',
      hargaDefault: Number(hargaDefault) || 0
    };
    if (idx >= 0) {
      this.state.master.katalogItemBelanja[idx] = item;
    } else {
      this.state.master.katalogItemBelanja.push(item);
    }
    this.saveState();
  }

  deleteKatalogItem(nama) {
    this.state.master.katalogItemBelanja = this.state.master.katalogItemBelanja.filter(k => k.nama !== nama);
    this.saveState();
  }

  // ============================================================================
  // EXPORT KE FORMAT BARIS GOOGLE SHEETS (OPSI A: RINCI PER TANGGAL PELAKSANAAN)
  // ============================================================================

  buildSheetExportPayload() {
    const dppkExportRows = [];
    let progCounter = 1;

    for (const prog of this.state.programs) {
      const progAnggaran = this.getAnggaranProgram(prog.id);
      // Baris Program di Sheet DPPK: Kolom B (SATUAN KERJA) & C (SUB SATUAN KERJA) dikosongkan persis seperti baris 2 Sheet DPPK asli Anda
      dppkExportRows.push({
        no: progCounter++,
        satker: '',
        subSatker: '',
        program: prog.nama,
        kegiatan: '',
        indikator: '',
        sasaran: '',
        waktu: '',
        anggaran: progAnggaran
      });

      const kegs = this.state.kegiatans.filter(k => k.programId === prog.id);
      for (const keg of kegs) {
        dppkExportRows.push({
          no: '',
          satker: keg.satker,
          subSatker: keg.subSatker,
          program: '',
          kegiatan: keg.nama,
          indikator: keg.indikator,
          sasaran: keg.sasaran,
          waktu: formatDateListForSheet(keg.tanggalList),
          anggaran: this.getAnggaranKegiatan(keg.id)
        });
      }
    }

    // 1. BARIS RINGKAS PER ITEM BELANJA (Tampilan 1 & Google Sheet RAB)
    // Jika dalam 1 item belanja terdapat kuantitas yang berbeda-beda antar tanggal
    // (contoh: Tgl 1 = 5, Tgl 2 = 10, Tgl 3 = 5, Tgl 4 = 10),
    // sistem otomatis mengelompokkannya berdasarkan Kuantitas yang sama sehingga menghasilkan
    // baris-baris yang rapi & 100% akurat di Sheet RAB:
    // - Baris A: "1 Januari 2027, 3 Januari 2027" | Qty: 5  | Frek: 2 Kali | Vol: 10
    // - Baris B: "2 Januari 2027, 4 Januari 2027" | Qty: 10 | Frek: 2 Kali | Vol: 20
    const rabSummaryRows = [];
    let summaryNo = 1;
    for (const item of this.getAllComputedRabItems()) {
      if (item.activeAllocations.length === 0) continue;

      // Kelompokkan tanggal pelaksanaan aktif berdasarkan angka kuantitas (qty) sesuai urutan kemunculan
      const qtyGroupsMap = new Map();
      for (const alloc of item.activeAllocations) {
        const qtyVal = Number(alloc.qty) || 0;
        if (qtyVal <= 0) continue;
        if (!qtyGroupsMap.has(qtyVal)) {
          qtyGroupsMap.set(qtyVal, []);
        }
        qtyGroupsMap.get(qtyVal).push(alloc.date);
      }

      const totalGroupsForItem = qtyGroupsMap.size;
      let groupIndex = 0;

      for (const [qtyVal, groupDates] of qtyGroupsMap.entries()) {
        groupIndex++;
        const sortedGroupDates = [...groupDates].sort();
        const tanggalGroupFormatted = sortedGroupDates.map(d => formatDateIndo(d, false)).join(', ');
        const freqCount = sortedGroupDates.length;
        const volumeGroup = qtyVal * freqCount;
        const jumlahGroup = volumeGroup * item.hargaSatuan;

        rabSummaryRows.push({
          no: summaryNo++,
          rabId: item.id,
          kegiatanId: item.kegiatanId,
          satker: item.satker,
          subSatker: item.subSatker,
          program: item.programNama,
          kegiatan: item.kegiatanNama,
          tanggal: tanggalGroupFormatted,
          groupDatesIso: sortedGroupDates,
          groupIndex,
          totalGroupsForItem,
          itemBelanja: item.itemBelanja,
          kuantitasJml: qtyVal,
          kuantitasKet: item.kuantitasKet,
          frekuensiJml: freqCount,
          frekuensiKet: item.frekuensiKet || 'Kali',
          volume: volumeGroup,
          hargaSatuan: item.hargaSatuan,
          jumlah: jumlahGroup,
          isUniformQty: totalGroupsForItem <= 1,
          frekuensiRealCount: freqCount
        });
      }
    }

    // 2. BARIS RINCI PER TANGGAL PELAKSANAAN (Tampilan 2: Setiap Tanggal Pelaksanaan jadi 1 baris tersendiri)
    const rabPerDateRows = [];
    let rabRowNo = 1;

    for (const keg of this.state.kegiatans) {
      const prog = this.state.programs.find(p => p.id === keg.programId);
      const kegItems = this.getRabItemsByKegiatan(keg.id);
      const kegDates = [...(keg.tanggalList || [])].sort();

      for (const dateIso of kegDates) {
        const tanggalFormatted = formatDateIndo(dateIso, false);
        for (const item of kegItems) {
          const alloc = item.dateAllocations.find(a => a.date === dateIso);
          if (alloc && alloc.enabled && Number(alloc.qty) > 0) {
            const qty = Number(alloc.qty);
            const freq = 1;
            const vol = qty * freq;
            const jumlah = vol * item.hargaSatuan;

            rabPerDateRows.push({
              no: rabRowNo++,
              rabId: item.id,
              kegiatanId: keg.id,
              dateIso: dateIso,
              satker: keg.satker,
              subSatker: keg.subSatker,
              program: prog ? prog.nama : '',
              kegiatan: keg.nama,
              tanggal: tanggalFormatted,
              itemBelanja: item.itemBelanja,
              kuantitasJml: qty,
              kuantitasKet: item.kuantitasKet,
              frekuensiJml: freq,
              frekuensiKet: item.frekuensiKet || 'Kali',
              volume: vol,
              hargaSatuan: item.hargaSatuan,
              jumlah: jumlah
            });
          }
        }
      }
    }

    // Hanya simpan metadata ringan (Users & Katalog Custom Ops) ke dalam sel JSON sheet MASTER
    // agar tidak pernah melebihi batas maksimum 50.000 karakter per sel di Google Sheets.
    // Seluruh data Program, Kegiatan, dan RAB sudah ditulis lengkap ke sheet DPPK & sheet RAB.
    const cleanStateForMaster = {
      master: {
        satkerList: this.getSatkerList(),
        satkerUpdatedAt: this.state.master?.satkerUpdatedAt || 0,
        users: this.getUsers(),
        usersUpdatedAt: this.state.master?.usersUpdatedAt || Date.now(),
        inputDeadline: this.getInputDeadlineConfig(),
        katalogCustomOps: this.state.master?.katalogCustomOps || undefined
      }
    };

    return {
      dppkExportRows,
      rabSummaryRows,
      rabPerDateRows,
      // Default yang dikirim ke Sheet RAB Google Spreadsheet adalah format seperti screenshot Anda (Tanggal pelaksanaan jadi satu kolom)
      rabExportRows: rabSummaryRows,
      appState: cleanStateForMaster
    };
  }
}

export const store = new Store();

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

import { APP_CONFIG, INITIAL_SEED_DATA, PERMANENT_SATKER_LIST, DEFAULT_USERS_LIST } from '../config/constants.js?v=202720';
import { KATALOG_SHEET_DATA } from '../config/katalogData.js?v=202720';
import { formatDateIndo, formatDateListForSheet, generateId } from '../utils/formatters.js?v=202720';

class Store {
  constructor() {
    this.listeners = [];
    this.state = this.loadState();
    this.settings = this.loadSettings();
    this.currentUser = this.loadAuthSession();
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
    } catch (e) {}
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
    } catch (e) {}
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
    } catch (e) {}
    return null;
  }

  saveInputDeadlineToStorage(configObj) {
    try {
      localStorage.setItem(APP_CONFIG.storageKeys.inputDeadline, JSON.stringify(configObj));
    } catch (e) {}
  }

  loadState() {
    const dedicatedUsers = this.loadUsersFromStorage();
    const dedicatedDeadline = this.loadInputDeadlineFromStorage();
    try {
      const saved = localStorage.getItem(APP_CONFIG.storageKeys.state);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.programs) && Array.isArray(parsed.kegiatans)) {
          parsed.master = parsed.master || {};
          parsed.master.satkerList = JSON.parse(JSON.stringify(PERMANENT_SATKER_LIST));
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
    if (dedicatedUsers && dedicatedUsers.users.length > 0) {
      seed.master.users = dedicatedUsers.users;
      seed.master.usersUpdatedAt = dedicatedUsers.usersUpdatedAt;
    }
    if (dedicatedDeadline && dedicatedDeadline.updatedAt > 0) {
      seed.master.inputDeadline = dedicatedDeadline;
    }
    return seed;
  }

  loadAuthSession() {
    try {
      const raw = localStorage.getItem(APP_CONFIG.storageKeys.authSession);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.username) {
          // Pastikan user masih ada di daftar users
          const users = this.getUsers();
          const matched = users.find(u => u.username.toLowerCase() === String(parsed.username).toLowerCase());
          if (matched) {
            return {
              id: matched.id,
              namaLengkap: matched.namaLengkap,
              username: matched.username,
              role: matched.role
            };
          }
        }
      }
    } catch (e) {}
    return null;
  }

  saveAuthSession(userObj) {
    try {
      if (userObj) {
        const sessionUser = {
          id: userObj.id,
          namaLengkap: userObj.namaLengkap,
          username: userObj.username,
          role: userObj.role
        };
        this.currentUser = sessionUser;
        localStorage.setItem(APP_CONFIG.storageKeys.authSession, JSON.stringify(sessionUser));
      } else {
        this.currentUser = null;
        localStorage.removeItem(APP_CONFIG.storageKeys.authSession);
      }
    } catch (e) {}
    this.notify();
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
    const config = {
      enabled: Boolean(enabled),
      startAt: String(startAt || '').trim(),
      endAt: String(endAt || '').trim(),
      note: String(note || '').trim(),
      updatedAt: Date.now(),
      updatedBy: this.currentUser ? this.currentUser.namaLengkap : 'Administrator Biktren'
    };
    this.state.master = this.state.master || {};
    this.state.master.inputDeadline = config;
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
    } catch (e) {}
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
    } catch (e) {}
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
    } catch (e) {}
    return fallback;
  }

  saveUiState(key, value) {
    try {
      const raw = sessionStorage.getItem('perencanaan2027_ui_state_v1');
      const parsed = raw ? JSON.parse(raw) : {};
      parsed[key] = value;
      sessionStorage.setItem('perencanaan2027_ui_state_v1', JSON.stringify(parsed));
    } catch (e) {}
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
    this.saveState();
  }

  replaceStateFromCloud(newState) {
    newState.master = newState.master || {};
    newState.master.satkerList = JSON.parse(JSON.stringify(PERMANENT_SATKER_LIST));

    const localUsersObj = this.loadUsersFromStorage();
    const localUsers = localUsersObj ? localUsersObj.users : this.getUsers();
    const localUpdatedAt = localUsersObj ? localUsersObj.usersUpdatedAt : (Number(this.state.master?.usersUpdatedAt) || 0);
    const cloudUsers = Array.isArray(newState.master.users) ? newState.master.users : [];
    const cloudUpdatedAt = Number(newState.master.usersUpdatedAt) || 0;

    // Jangan pernah menimpa perubahan Users lokal yang lebih baru dengan data lama dari Cloud
    if (cloudUsers.length === 0 || localUpdatedAt > cloudUpdatedAt) {
      newState.master.users = localUsers;
      newState.master.usersUpdatedAt = localUpdatedAt;
    } else {
      this.saveUsersToStorage(cloudUsers, cloudUpdatedAt);
    }

    // Pertahankan pengaturan Batas Waktu Input DPPK & RAB terbaru antara lokal dan Cloud
    const localDeadline = this.loadInputDeadlineFromStorage() || this.state.master?.inputDeadline;
    const cloudDeadline = newState.master?.inputDeadline;
    const localDlAt = Number(localDeadline?.updatedAt) || 0;
    const cloudDlAt = Number(cloudDeadline?.updatedAt) || 0;
    if (localDeadline && (!cloudDeadline || localDlAt >= cloudDlAt)) {
      newState.master.inputDeadline = localDeadline;
    } else if (cloudDeadline) {
      this.saveInputDeadlineToStorage(cloudDeadline);
    }

    const localKatalogOps = this.state.master?.katalogCustomOps;
    const cloudKatalogOps = newState.master?.katalogCustomOps;
    if (localKatalogOps && (!cloudKatalogOps || (Number(localKatalogOps.updatedAt) || 0) > (Number(cloudKatalogOps.updatedAt) || 0))) {
      newState.master.katalogCustomOps = localKatalogOps;
    }
    if (Array.isArray(newState.master.katalogSheet) && newState.master.katalogSheet.length > 0) {
      newState.master.katalogSheet = this.applyKatalogCustomOps(newState.master.katalogSheet, newState.master.katalogCustomOps);
      this.saveKatalogToStorage(newState.master.katalogSheet);
    }

    this.state = newState;
    this.settings.lastSyncAt = new Date().toISOString();
    this.settings.lastSyncStatus = 'synced';
    this.saveSettings(false);
    this.saveState(false);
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
    this.persistUsersChange();
    return newUser;
  }

  updateUser(id, { namaLengkap, username, password, role }) {
    const users = this.getUsers();
    const idx = users.findIndex(u => u.id === id);
    if (idx === -1) throw new Error('User tidak ditemukan');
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
    } catch (e) {}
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
    } catch (e) {}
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

  addProgram({ kode, nama }) {
    this.assertDppkRabEditable();
    const cleanKode = String(kode || (this.state.programs.length + 1)).trim();
    const formattedNama = nama.startsWith(cleanKode) ? nama : `${cleanKode}. ${nama}`;
    const newProg = {
      id: generateId('prog'),
      kode: cleanKode,
      nama: formattedNama
    };
    this.state.programs.push(newProg);
    this.saveState();
    return newProg;
  }

  updateProgram(id, { kode, nama }) {
    this.assertDppkRabEditable();
    const idx = this.state.programs.findIndex(p => p.id === id);
    if (idx === -1) return null;
    const oldProg = this.state.programs[idx];
    const cleanKode = String(kode || oldProg.kode).trim();
    this.state.programs[idx] = {
      ...oldProg,
      kode: cleanKode,
      nama: nama || oldProg.nama
    };
    this.saveState();
    return this.state.programs[idx];
  }

  deleteProgram(id) {
    this.assertDppkRabEditable();
    const kegIds = this.state.kegiatans.filter(k => k.programId === id).map(k => k.id);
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

    const newKeg = {
      id: generateId('keg'),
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

    this.saveState();
    return this.state.kegiatans[idx];
  }

  deleteKegiatan(id) {
    this.assertDppkRabEditable();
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

    const newItem = {
      id: generateId('rab'),
      kegiatanId: payload.kegiatanId,
      itemBelanja: payload.itemBelanja || '',
      jenisBelanja: payload.jenisBelanja || 'Pembelian',
      kuantitasKet: payload.kuantitasKet || 'Orang',
      frekuensiKet: payload.frekuensiKet || 'Kali',
      hargaSatuan: Number(payload.hargaSatuan) || 0,
      dateAllocations
    };
    this.state.rabItems.push(newItem);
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
    this.saveState();
    return this.state.rabItems[idx];
  }

  deleteRabItem(id) {
    this.assertDppkRabEditable();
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

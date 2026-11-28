/**
 * Fitur 5: Modul Manajemen Users (Kategori: Admin & Reader)
 * Mengelola akun pengguna aplikasi:
 * - Tambah / Edit / Hapus User
 * - Kolom: Nama Lengkap, Username, Password, dan Kategori (Admin / Reader)
 * - Dilengkapi 3 Kartu Shape KPI (Total Users, Kategori Admin, Kategori Reader) & Filter
 */

import { store } from '../state/store.js?v=202718';
import { formatNumber, escapeHtml } from '../utils/formatters.js?v=202718';
import { openModal, openConfirmModal } from '../components/modal.js?v=202718';
import { showToast } from '../components/toast.js?v=202718';
import { pushToGoogleSheets } from '../services/googleSheetsService.js?v=202718';

function autoSyncUsersToCloud() {
  // Auto-sync sudah otomatis ditangani oleh store.subscribe -> scheduleAutoPushToGoogleSheets()
}

let usersFilterState = {
  search: '',
  role: '', // '' | 'admin' | 'reader'
  revealedPasswords: {} // { [userId]: boolean }
};

export function renderUsersView(container) {
  const allUsers = store.getUsers();
  const isAdmin = store.isAdmin();

  const totalAdmin = allUsers.filter(u => u.role === 'admin').length;
  const totalReader = allUsers.filter(u => u.role === 'reader').length;

  const filteredUsers = allUsers.filter(u => {
    if (usersFilterState.role && u.role !== usersFilterState.role) return false;
    if (usersFilterState.search) {
      const q = usersFilterState.search.trim().toLowerCase();
      return (
        (u.namaLengkap || '').toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q) ||
        (u.role || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  container.innerHTML = `
    <!-- TOP FILTER BAR -->
    <div class="top-filter-card">
      <div style="display:grid; grid-template-columns: 1.6fr 1fr auto; gap:10px; align-items:center;">
        <div class="filter-input-wrap">
          <span class="filter-input-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          </span>
          <input
            type="search"
            id="usr-filter-search"
            class="form-control"
            placeholder="Cari nama lengkap atau username..."
            value="${escapeHtml(usersFilterState.search)}"
          />
        </div>

        <div class="filter-input-wrap">
          <span class="filter-input-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
          </span>
          <select id="usr-filter-role" class="form-control">
            <option value="">Semua Kategori (Admin &amp; Reader)</option>
            <option value="admin" ${usersFilterState.role === 'admin' ? 'selected' : ''}>Kategori: Admin</option>
            <option value="reader" ${usersFilterState.role === 'reader' ? 'selected' : ''}>Kategori: Reader</option>
          </select>
        </div>

        ${isAdmin ? `
          <button type="button" class="btn btn-primary" id="btn-add-user" style="height:38px;">
            + Tambah User Baru
          </button>
        ` : ''}
      </div>
    </div>

    <!-- 3 SHAPE KPI CARDS -->
    <div class="shape-kpi-grid">
      <div class="shape-kpi-card shape-blue">
        <div>
          <div class="shape-kpi-label">TOTAL USERS TERDAFTAR</div>
          <div class="shape-kpi-value">${formatNumber(allUsers.length)} User</div>
        </div>
        <div class="shape-kpi-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
        </div>
      </div>

      <div class="shape-kpi-card shape-green">
        <div>
          <div class="shape-kpi-label">KATEGORI ADMIN (AKSES PENUH)</div>
          <div class="shape-kpi-value">${formatNumber(totalAdmin)} Admin</div>
        </div>
        <div class="shape-kpi-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
        </div>
      </div>

      <div class="shape-kpi-card shape-orange">
        <div>
          <div class="shape-kpi-label">KATEGORI READER (LIHAT &amp; UNDUH)</div>
          <div class="shape-kpi-value">${formatNumber(totalReader)} Reader</div>
        </div>
        <div class="shape-kpi-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
        </div>
      </div>
    </div>

    <!-- TABEL MANAJEMEN USERS -->
    <div class="surface-card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Daftar Akun Pengguna (Users)</h3>
          <p class="card-subtitle">
            <strong>Admin</strong> memiliki akses penuh untuk menambah/mengubah DPPK, RAB, Users, dan simpan ke Google Sheet.
            <strong>Reader</strong> hanya dapat melihat, memfilter, dan mengunduh laporan CSV.
          </p>
        </div>
      </div>

      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:55px;" class="text-center">NO</th>
              <th>NAMA LENGKAP</th>
              <th style="width:200px;">USERNAME</th>
              <th style="width:200px;">PASSWORD</th>
              <th style="width:160px;" class="text-center">KATEGORI</th>
              <th style="width:220px;">HAK AKSES</th>
              ${isAdmin ? `<th style="width:140px;" class="text-center">AKSI</th>` : ''}
            </tr>
          </thead>
          <tbody>
            ${filteredUsers.length === 0 ? `
              <tr>
                <td colspan="${isAdmin ? 7 : 6}" class="text-center" style="padding:36px; color:var(--text-muted);">
                  Tidak ada akun user yang cocok dengan pencarian.
                </td>
              </tr>
            ` : filteredUsers.map((u, idx) => {
              const isCurrent = store.currentUser && store.currentUser.id === u.id;
              const isRevealed = Boolean(usersFilterState.revealedPasswords[u.id]);
              return `
                <tr>
                  <td class="text-center font-mono">${idx + 1}</td>
                  <td>
                    <div class="font-bold" style="color:var(--slate-900); display:flex; align-items:center; gap:8px;">
                      <span>${escapeHtml(u.namaLengkap)}</span>
                      ${isCurrent ? `<span class="badge badge-indigo" style="font-size:10px;">Akun Anda</span>` : ''}
                    </div>
                  </td>
                  <td class="font-mono font-bold" style="color:var(--primary-700);">
                    ${escapeHtml(u.username)}
                  </td>
                  <td>
                    ${isAdmin ? `
                      <div style="display:flex; align-items:center; gap:8px;">
                        <span class="font-mono text-xs" style="background:var(--slate-100); padding:3px 8px; border-radius:6px;">
                          ${isRevealed ? escapeHtml(u.password) : '&bull;&bull;&bull;&bull;&bull;&bull;'}
                        </span>
                        <button
                          type="button"
                          class="btn btn-ghost btn-xs"
                          data-toggle-reveal-pass="${u.id}"
                          title="${isRevealed ? 'Sembunyikan' : 'Lihat Password'}"
                        >
                          ${isRevealed ? 'Tutup' : 'Lihat'}
                        </button>
                      </div>
                    ` : `<span class="text-muted font-mono">&bull;&bull;&bull;&bull;&bull;&bull;</span>`}
                  </td>
                  <td class="text-center">
                    <span class="badge ${u.role === 'admin' ? 'badge-indigo' : 'badge-amber'}" style="text-transform:uppercase; font-weight:800;">
                      ${u.role === 'admin' ? 'ADMIN' : 'READER'}
                    </span>
                  </td>
                  <td class="text-xs text-muted">
                    ${u.role === 'admin'
                      ? 'Kelola DPPK, RAB, Users &amp; Simpan Sheet'
                      : 'Lihat Data, Filter, Kalender &amp; Unduh CSV'
                    }
                  </td>
                  ${isAdmin ? `
                    <td class="text-center">
                      <div style="display:flex; gap:6px; justify-content:center;">
                        <button type="button" class="btn btn-secondary btn-xs" data-edit-user="${u.id}">Edit</button>
                        <button type="button" class="btn btn-ghost-danger btn-xs" data-del-user="${u.id}">Hapus</button>
                      </div>
                    </td>
                  ` : ''}
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  // Event Listeners Filter
  container.querySelector('#usr-filter-search')?.addEventListener('input', (e) => {
    usersFilterState.search = e.target.value;
    const pos = e.target.selectionStart;
    renderUsersView(container);
    const inputAfter = container.querySelector('#usr-filter-search');
    if (inputAfter) {
      inputAfter.focus();
      try { inputAfter.setSelectionRange(pos, pos); } catch (_) {}
    }
  });

  container.querySelector('#usr-filter-role')?.addEventListener('change', (e) => {
    usersFilterState.role = e.target.value;
    renderUsersView(container);
  });

  container.querySelector('#btn-add-user')?.addEventListener('click', () => {
    openUserModal(null, () => renderUsersView(container));
  });

  container.querySelectorAll('[data-toggle-reveal-pass]').forEach(btn => {
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-toggle-reveal-pass');
      usersFilterState.revealedPasswords[uid] = !usersFilterState.revealedPasswords[uid];
      renderUsersView(container);
    });
  });

  container.querySelectorAll('[data-edit-user]').forEach(btn => {
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-edit-user');
      const target = store.getUsers().find(u => u.id === uid);
      if (target) openUserModal(target, () => renderUsersView(container));
    });
  });

  container.querySelectorAll('[data-del-user]').forEach(btn => {
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-del-user');
      const target = store.getUsers().find(u => u.id === uid);
      if (!target) return;
      openConfirmModal({
        title: 'Hapus Akun Pengguna?',
        messageHtml: 'Apakah Anda yakin ingin menghapus akun user ini dari sistem?',
        targetName: `${escapeHtml(target.namaLengkap)} (@${escapeHtml(target.username)})`,
        subDetail: `Kategori Role: ${target.role.toUpperCase()}`,
        warningText: 'Pengguna ini tidak akan bisa login lagi setelah akunnya dihapus.',
        confirmText: 'Ya, Hapus User',
        onConfirm: () => {
          try {
            store.deleteUser(uid);
            showToast('User berhasil dihapus!', 'info');
            renderUsersView(container);
            autoSyncUsersToCloud();
          } catch (err) {
            showToast(err.message, 'error');
          }
        }
      });
    });
  });
}

function openUserModal(existingUser = null, onSaved) {
  openModal({
    title: existingUser ? `Edit User (${existingUser.username})` : 'Tambah User Baru',
    subtitle: 'Isi Nama Lengkap, Username, Password, dan pilih Kategori (Admin atau Reader)',
    size: 'sm',
    contentHtml: `
      <div class="form-grid">
        <div class="form-group col-12">
          <label class="form-label">1. Nama Lengkap *</label>
          <input
            type="text"
            id="modal-usr-nama"
            class="form-control"
            value="${escapeHtml(existingUser ? existingUser.namaLengkap : '')}"
            placeholder="Contoh: Ust. Ahmad Fauzi"
            autofocus
          />
        </div>

        <div class="form-group col-12">
          <label class="form-label">2. Username *</label>
          <input
            type="text"
            id="modal-usr-username"
            class="form-control font-mono"
            value="${escapeHtml(existingUser ? existingUser.username : '')}"
            placeholder="Contoh: ahmadfauzi"
          />
        </div>

        <div class="form-group col-12">
          <label class="form-label">3. Password *</label>
          <input
            type="text"
            id="modal-usr-password"
            class="form-control font-mono"
            value="${escapeHtml(existingUser ? existingUser.password : '')}"
            placeholder="Masukkan password akun..."
          />
        </div>

        <div class="form-group col-12">
          <label class="form-label">4. Kategori User *</label>
          <select id="modal-usr-role" class="form-control">
            <option value="reader" ${existingUser && existingUser.role === 'reader' ? 'selected' : ''}>Reader (Hanya Lihat, Filter &amp; Unduh CSV)</option>
            <option value="admin" ${existingUser && existingUser.role === 'admin' ? 'selected' : ''}>Admin (Akses Penuh Tambah/Edit/Hapus &amp; Simpan Sheet)</option>
          </select>
        </div>
      </div>
    `,
    onConfirm: (overlay) => {
      const namaLengkap = overlay.querySelector('#modal-usr-nama').value.trim();
      const username = overlay.querySelector('#modal-usr-username').value.trim();
      const password = overlay.querySelector('#modal-usr-password').value.trim();
      const role = overlay.querySelector('#modal-usr-role').value;

      if (!namaLengkap) {
        showToast('Nama Lengkap wajib diisi!', 'error');
        return false;
      }
      if (!username) {
        showToast('Username wajib diisi!', 'error');
        return false;
      }
      if (!password) {
        showToast('Password wajib diisi!', 'error');
        return false;
      }

      try {
        if (existingUser) {
          store.updateUser(existingUser.id, { namaLengkap, username, password, role });
          showToast('Data user berhasil diperbarui!', 'success');
        } else {
          store.addUser({ namaLengkap, username, password, role });
          showToast('User baru berhasil ditambahkan!', 'success');
        }
        if (onSaved) onSaved();
        autoSyncUsersToCloud();
        return true;
      } catch (err) {
        showToast(err.message, 'error');
        return false;
      }
    }
  });
}

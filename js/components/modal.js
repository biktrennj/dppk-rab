/**
 * Komponen Modal Dialog Reusable:
 * 1. openModal(...)        -> Modal Form Tambah/Edit & Detail
 * 2. openConfirmModal(...) -> Modal Konfirmasi Modern (Pengganti window.confirm bawaan browser)
 */

export function openModal({ title, subtitle = '', size = 'md', contentHtml, onMount, onConfirm, confirmText = 'Simpan', cancelText = 'Batal', hideFooter = false, hideConfirm = false }) {
  closeModal();

  const overlay = document.createElement('div');
  overlay.id = 'active-modal-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal-card modal-${size}" role="dialog" aria-modal="true">
      <div class="modal-header">
        <div>
          <h3 class="modal-title">${title}</h3>
          ${subtitle ? `<p class="modal-subtitle">${subtitle}</p>` : ''}
        </div>
        <button type="button" class="modal-close-btn" data-close-modal aria-label="Tutup">&times;</button>
      </div>
      <div class="modal-body">
        ${contentHtml}
      </div>
      ${hideFooter ? '' : `
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-close-modal>${cancelText}</button>
          ${hideConfirm ? '' : `<button type="button" class="btn btn-primary" id="modal-confirm-btn">${confirmText}</button>`}
        </div>
      `}
    </div>
  `;

  document.body.appendChild(overlay);

  overlay.querySelectorAll('[data-close-modal]').forEach(btn => {
    btn.addEventListener('click', () => closeModal());
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeModal();
  });

  const confirmBtn = overlay.querySelector('#modal-confirm-btn');
  if (confirmBtn && onConfirm) {
    confirmBtn.addEventListener('click', () => {
      const shouldClose = onConfirm(overlay);
      if (shouldClose !== false) {
        closeModal();
      }
    });
  }

  if (typeof onMount === 'function') {
    onMount(overlay);
  }

  return overlay;
}

export function closeModal() {
  const existing = document.getElementById('active-modal-overlay');
  if (existing) existing.remove();
}

/**
 * Modal Konfirmasi Modern (Khusus Aksi Destruktif: Hapus Program, Kegiatan, RAB, User, Katalog, & Reset Data)
 */
export function openConfirmModal({
  title = 'Konfirmasi Hapus Data',
  messageHtml = 'Apakah Anda yakin ingin menghapus data ini?',
  targetName = '',
  subDetail = '',
  warningText = 'Data yang dihapus akan langsung disinkronkan dan tidak dapat dikembalikan.',
  confirmText = 'Ya, Hapus',
  cancelText = 'Batal',
  variant = 'danger', // 'danger' | 'warning'
  onConfirm
}) {
  closeConfirmModal();

  const overlay = document.createElement('div');
  overlay.id = 'active-confirm-modal-overlay';
  overlay.className = 'modal-overlay confirm-modal-overlay';

  const iconSvg = variant === 'warning'
    ? `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`
    : `<svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>`;

  overlay.innerHTML = `
    <div class="confirm-dialog-card" role="alertdialog" aria-modal="true">
      <div class="confirm-dialog-body">
        <div class="confirm-icon-ring is-${variant}">
          <div class="confirm-icon-inner">
            ${iconSvg}
          </div>
        </div>

        <h3 class="confirm-dialog-title">${title}</h3>
        <div class="confirm-dialog-message">${messageHtml}</div>

        ${targetName ? `
          <div class="confirm-target-box">
            <div class="confirm-target-name">${targetName}</div>
            ${subDetail ? `<div class="confirm-target-sub">${subDetail}</div>` : ''}
          </div>
        ` : ''}

        ${warningText ? `
          <div class="confirm-warning-note">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="flex-shrink:0; margin-top:1px;"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            <span>${warningText}</span>
          </div>
        ` : ''}
      </div>

      <div class="confirm-dialog-footer">
        <button type="button" class="btn btn-secondary confirm-btn-cancel" data-close-confirm>
          ${cancelText}
        </button>
        <button type="button" class="btn ${variant === 'warning' ? 'btn-primary' : 'btn-danger'} confirm-btn-ok" id="confirm-modal-ok-btn">
          ${confirmText}
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      closeConfirmModal();
    }
  };
  document.addEventListener('keydown', handleKeyDown);
  overlay._cleanupKey = () => document.removeEventListener('keydown', handleKeyDown);

  overlay.querySelectorAll('[data-close-confirm]').forEach(btn => {
    btn.addEventListener('click', () => closeConfirmModal());
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeConfirmModal();
  });

  const okBtn = overlay.querySelector('#confirm-modal-ok-btn');
  if (okBtn) {
    okBtn.focus();
    okBtn.addEventListener('click', () => {
      closeConfirmModal();
      if (typeof onConfirm === 'function') {
        onConfirm();
      }
    });
  }

  return overlay;
}

export function closeConfirmModal() {
  const existing = document.getElementById('active-confirm-modal-overlay');
  if (existing) {
    if (typeof existing._cleanupKey === 'function') existing._cleanupKey();
    existing.remove();
  }
}

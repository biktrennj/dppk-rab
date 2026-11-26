/**
 * Komponen Modal Dialog Reusable (Form Tambah/Edit & Konfirmasi)
 */

export function openModal({ title, subtitle = '', size = 'md', contentHtml, onMount, onConfirm, confirmText = 'Simpan', cancelText = 'Batal', hideFooter = false }) {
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
          <button type="button" class="btn btn-primary" id="modal-confirm-btn">${confirmText}</button>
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

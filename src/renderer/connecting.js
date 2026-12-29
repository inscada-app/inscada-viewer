document.addEventListener('DOMContentLoaded', async () => {
  const params = new URLSearchParams(window.location.search);
  const certRejected = params.get('certRejected') === '1';
  // Set when the server is reachable but its page could not be shown
  const reason = params.get('reason');

  if (window.inscada) {
    try {
      const status = await window.inscada.getConnectionStatus();
      document.getElementById('target-url').textContent = status.url || '';
    } catch {
      // Preload might not be available
    }

    try {
      const strings = await window.inscada.getLocaleStrings();
      document.getElementById('connecting-title').textContent = certRejected
        ? strings['connecting.certRejectedTitle']
        : strings['connecting.title'];
      document.getElementById('connecting-info').textContent = certRejected
        ? strings['connecting.certRejectedInfo']
        : strings['connecting.info'];
      if (reason) {
        const detail = document.getElementById('connecting-detail');
        detail.textContent = strings['connecting.loadFailed'].replace('{reason}', reason);
        detail.hidden = false;
      }
    } catch {
      // Locale might not be available
    }
  }

  if (certRejected) {
    document.getElementById('spinner').style.display = 'none';
    document.getElementById('status-icon').classList.add('warning');
  }
});

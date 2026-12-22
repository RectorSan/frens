// Runs before the page draws, so a saved light theme never flashes dark first.
try { document.documentElement.dataset.theme = localStorage.getItem('theme') === 'light' ? 'light' : 'dark'; } catch { /* storage is off: dark */ }

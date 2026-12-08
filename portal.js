(() => {
  const progressLabel = document.querySelector('#hamdoku-progress');
  if (!progressLabel) return;

  try {
    const saved = JSON.parse(localStorage.getItem('hamdoku-save-v1') || 'null');
    if (!saved || !Number.isInteger(saved.level) || saved.level < 1) return;
    const hasProgress = saved.level > 1 || saved.completed ||
      (Array.isArray(saved.pieces) && saved.pieces.some(Boolean)) ||
      (Array.isArray(saved.marks) && saved.marks.some(Boolean));
    if (hasProgress) progressLabel.textContent = `つづきから · レベル ${saved.level}`;
  } catch (_) {
    // Storage can be unavailable in private browsing; the game remains playable.
  }
})();

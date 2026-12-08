importScripts('./logic.js');

const MAX_ATTEMPTS = 320;
const ATTEMPTS_PER_TURN = 4;

self.onmessage = (event) => {
  const { difficulty, firstCell, seed, requestId } = event.data || {};
  const config = self.HamSweeperLogic.DIFFICULTIES[difficulty];
  if (!config || !Number.isInteger(firstCell) || !Number.isInteger(seed)) {
    self.postMessage({ type: 'error', requestId, message: '盤面の条件を読み込めませんでした。' });
    return;
  }

  let attempt = 0;
  function batch() {
    for (let i = 0; i < ATTEMPTS_PER_TURN && attempt < MAX_ATTEMPTS; i++, attempt++) {
      const layout = self.HamSweeperLogic.candidateFor(difficulty, firstCell, seed, attempt);
      if (layout && self.HamSweeperLogic.isGuessFree(layout, firstCell)) {
        self.postMessage({ type: 'ready', requestId, layout });
        return;
      }
    }
    if (attempt >= MAX_ATTEMPTS) {
      self.postMessage({ type: 'error', requestId, message: '推測なしで解ける盤面を用意できませんでした。条件は変えずに、もう一度お試しください。' });
      return;
    }
    self.postMessage({ type: 'progress', requestId, attempt });
    setTimeout(batch, 0);
  }
  batch();
};

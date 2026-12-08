(() => {
  'use strict';

  const Logic = window.HamSweeperLogic;
  const STORAGE_KEY = 'hamsweeper-save-v1';
  const DIFFICULTIES = Logic.DIFFICULTIES;
  const $ = (selector) => document.querySelector(selector);
  const boardEl = $('#board');
  const statusEl = $('#status-message');
  const statusCard = $('.status-card');
  const spinnerEl = $('#generation-spinner');
  const generationMessage = $('#generation-message');
  const difficultySelect = $('#difficulty-select');
  const modeOpenButton = $('#mode-open');
  const modeFlagButton = $('#mode-flag');
  const hintButton = $('#hint-button');
  const hintDialog = $('#hint-dialog');
  const restartDialog = $('#restart-dialog');
  const confirmDialog = $('#confirm-dialog');
  const settingsDialog = $('#settings-dialog');
  const resultDialog = $('#result-dialog');

  const SOUND_LAYERS = {
    reveal: [[0, 610, 410, .105, .046, .003, 'sine'], [0, 1120, 760, .067, .017, .002, 'triangle']],
    cascade: [[0, 480, 620, .09, .027, .003, 'triangle'], [.075, 620, 760, .095, .022, .003, 'sine'], [.15, 760, 930, .115, .018, .004, 'triangle']],
    flag: [[0, 340, 520, .085, .038, .004, 'sine'], [.018, 920, 1230, .105, .026, .004, 'triangle'], [.07, 1230, 1040, .08, .012, .004, 'sine']],
    unflag: [[0, 820, 620, .08, .025, .003, 'triangle'], [.025, 470, 350, .105, .03, .005, 'sine']],
    mode: [[0, 600, 760, .065, .024, .003, 'sine'], [.055, 780, 940, .075, .021, .004, 'triangle']],
    hint: [[0, 740, 740, .13, .033, .006, 'sine'], [.055, 1110, 1110, .17, .022, .008, 'triangle'], [.12, 1480, 1480, .16, .012, .009, 'sine']],
    wake: [[0, 720, 270, .23, .068, .008, 'sine'], [.018, 1220, 760, .14, .026, .005, 'triangle'], [.105, 520, 400, .15, .018, .008, 'sine']],
    clear: [[0, 523, 523, .29, .052, .009, 'triangle'], [.09, 659, 659, .32, .045, .009, 'sine'], [.18, 784, 784, .38, .045, .01, 'triangle'], [.28, 1047, 1047, .48, .035, .012, 'sine'], [.28, 659, 659, .40, .022, .013, 'sine']],
    loss: [[0, 360, 250, .19, .038, .009, 'sine'], [.07, 250, 200, .22, .024, .013, 'triangle']],
    button: [[0, 570, 400, .052, .033, .003, 'triangle'], [0, 920, 700, .034, .011, .002, 'sine']]
  };

  let state = freshState('easy', true);
  let mode = 'open';
  let worker = null;
  let requestId = 0;
  let pendingDifficulty = null;
  let generationError = '';
  let revealSequence = null;
  let flagAnimation = null;
  let hintTarget = null;
  let audioContext = null;
  let audioOutput = null;
  let audioResume = null;
  let activeSounds = [];
  let lastSoundAt = -Infinity;

  function freshState(difficulty, soundEnabled) {
    const save = Logic.createReadySave(difficulty, soundEnabled);
    return { ...save, numbers: [] };
  }

  function seedForBoard() {
    const words = new Uint32Array(1);
    if (window.crypto?.getRandomValues) window.crypto.getRandomValues(words);
    else words[0] = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    return words[0] >>> 0;
  }

  function size() { return DIFFICULTIES[state.difficulty].size; }
  function hamCount() { return DIFFICULTIES[state.difficulty].hamsters; }
  function bitSet(bits) { return new Set((bits || []).flatMap((value, index) => value ? [index] : [])); }
  function boolArrayFrom(set, length = size() ** 2) { return Array.from({ length }, (_, index) => set.has(index)); }
  function layout() { return { size: size(), hamsterCount: hamCount(), mines: state.mines, numbers: state.numbers }; }
  function hasLayout() { return ['playing', 'won', 'lost'].includes(state.status) && Array.isArray(state.mines) && state.mines.length === hamCount(); }

  function save() {
    try {
      const { version, difficulty, soundEnabled, status, firstCell, seed, attempt, mines, opened, flags, hitIndex } = state;
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ version, difficulty, soundEnabled, status, firstCell, seed, attempt, mines, opened, flags, hitIndex }));
    } catch (_) {
      // Keep the current board playable when storage is unavailable.
    }
  }

  function load() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      const normalized = Logic.normalizeSave(stored);
      if (normalized) state = { ...normalized, numbers: normalized.numbers || [] };
    } catch (_) {
      state = freshState('easy', true);
    }
  }

  function primeAudio() {
    if (!state.soundEnabled) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      if (!audioContext) {
        audioContext = new Audio();
        audioOutput = audioContext.createGain();
        audioOutput.gain.value = .72;
        audioOutput.connect(audioContext.destination);
      }
      if (audioContext.state !== 'running' && !audioResume) {
        audioResume = audioContext.resume().catch(() => {}).finally(() => { audioResume = null; });
      }
    } catch (_) { /* Audio is an optional enhancement. */ }
  }

  function scheduleSound(kind) {
    const now = audioContext.currentTime;
    activeSounds = activeSounds.filter((sound) => sound.end > now);
    const layers = SOUND_LAYERS[kind];
    if (!layers) return;
    if (now - lastSoundAt < .028 && kind !== 'clear' && kind !== 'wake') return;
    const peak = layers.reduce((sum, layer) => sum + layer[4], 0);
    const existingPeak = activeSounds.reduce((sum, sound) => sum + sound.peak, 0);
    if (existingPeak + peak > (kind === 'clear' ? .9 : .48)) return;
    const end = now + Math.max(...layers.map((layer) => layer[0] + layer[3]));
    activeSounds.push({ end, peak });
    lastSoundAt = now;
    for (const [offset, from, to, duration, volume, attack, type] of layers) {
      const start = now + offset;
      const oscillator = audioContext.createOscillator();
      const envelope = audioContext.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(from, start);
      if (from !== to) oscillator.frequency.exponentialRampToValueAtTime(to, start + duration * .62);
      envelope.gain.setValueAtTime(.0001, start);
      envelope.gain.exponentialRampToValueAtTime(volume, start + attack);
      envelope.gain.exponentialRampToValueAtTime(.0001, start + duration);
      oscillator.connect(envelope);
      envelope.connect(audioOutput);
      oscillator.onended = () => { oscillator.disconnect(); envelope.disconnect(); };
      oscillator.start(start);
      oscillator.stop(start + duration);
    }
  }

  function playSfx(kind) {
    if (!state.soundEnabled) return;
    primeAudio();
    if (!audioContext) return;
    if (audioContext.state === 'running') { scheduleSound(kind); return; }
    const requestedAt = Date.now();
    audioContext.resume().then(() => {
      if (audioContext?.state === 'running' && Date.now() - requestedAt < 180) scheduleSound(kind);
    }).catch(() => {});
  }

  function updateSoundSetting(enabled) {
    state.soundEnabled = enabled;
    if (audioOutput) audioOutput.gain.setTargetAtTime(enabled ? .72 : 0, audioContext.currentTime, .015);
    save();
    if (enabled) playSfx('button');
  }

  function updateMode() {
    modeOpenButton.classList.toggle('active', mode === 'open');
    modeFlagButton.classList.toggle('active', mode === 'flag');
    modeOpenButton.setAttribute('aria-pressed', String(mode === 'open'));
    modeFlagButton.setAttribute('aria-pressed', String(mode === 'flag'));
  }

  function updateBoardNote() {
    const finePointer = window.matchMedia?.('(pointer: fine)').matches;
    $('#board-note').textContent = finePointer
      ? '左クリックで開く · 右クリックでZフラグ · 操作ボタンも使えます'
      : '「開く／フラグ」を選んでタップ · 数字をタップすると周囲を開きます';
  }

  function createFlagMark(animated = false, leaving = false) {
    const mark = document.createElement('span');
    mark.className = `flag-mark${animated ? ' pop-in' : ''}${leaving ? ' pop-out' : ''}`;
    mark.setAttribute('aria-hidden', 'true');
    const z = document.createElement('span');
    z.className = 'flag-z';
    z.textContent = 'Zzz';
    mark.append(z);
    return mark;
  }

  function render() {
    const boardSize = size();
    const cellCount = boardSize * boardSize;
    const hasBoard = hasLayout();
    const mines = hasBoard ? new Set(state.mines) : new Set();
    const opened = bitSet(state.opened);
    const flags = bitSet(state.flags);
    const terminal = state.status === 'won' || state.status === 'lost';
    const focusIndex = document.activeElement?.closest?.('.cell')?.dataset.index;

    difficultySelect.value = state.difficulty;
    $('#ham-count').textContent = String(hamCount());
    $('#flag-count').textContent = String(flags.size);
    $('#sound-toggle').checked = state.soundEnabled;
    boardEl.style.setProperty('--size', boardSize);
    boardEl.setAttribute('aria-label', `${boardSize}かける${boardSize}の盤面`);
    boardEl.setAttribute('aria-busy', String(state.status === 'generating'));
    statusCard.classList.toggle('loading', state.status === 'generating');
    spinnerEl.hidden = state.status !== 'generating';
    generationMessage.hidden = !generationError;
    generationMessage.textContent = generationError;
    hintButton.disabled = terminal || state.status === 'generating';
    $('#restart-button').disabled = state.status === 'generating';
    updateMode();
    updateBoardNote();

    if (state.status === 'generating') statusEl.textContent = '推測なしの盤面を準備中…';
    else if (state.status === 'won') statusEl.textContent = 'みんなぐっすり！';
    else if (state.status === 'lost') statusEl.textContent = 'ハムスターが目を覚ましました';
    else if (state.status === 'playing') statusEl.textContent = '数字を手がかりに、安全なマスを開こう';
    else statusEl.textContent = generationError ? '盤面を準備できませんでした' : '最初のマスを選んでね';

    const face = $('#status-face');
    face.src = './assets/sleeping.png';

    boardEl.replaceChildren();
    const revealOrder = revealSequence ? new Map(revealSequence.map((index, order) => [index, order])) : new Map();
    const mineArtVisible = terminal && hasBoard;
    for (let index = 0; index < cellCount; index++) {
      const row = Math.floor(index / boardSize) + 1;
      const col = index % boardSize + 1;
      const isOpen = opened.has(index);
      const isFlagged = flags.has(index);
      const isMine = mineArtVisible && mines.has(index);
      const hit = state.status === 'lost' && index === state.hitIndex;
      const wrongFlag = mineArtVisible && isFlagged && !mines.has(index);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'cell';
      button.dataset.index = String(index);
      button.setAttribute('aria-label', `${row}行${col}列、${hit ? '驚いて起きたハムスター' : isMine ? '眠っているハムスター' : isOpen ? (state.numbers[index] ? `数字${state.numbers[index]}` : '空白') : isFlagged ? 'フラグ' : '未開放'}`);

      if (isOpen) {
        button.classList.add('opened');
        if (state.numbers[index] > 0) {
          button.classList.add(`number-${state.numbers[index]}`);
          const value = document.createElement('span');
          value.className = 'cell-value';
          value.textContent = String(state.numbers[index]);
          button.append(value);
        }
      }
      if (revealOrder.has(index)) {
        button.classList.add('reveal-pop');
        button.style.setProperty('--reveal-delay', `${Math.min(revealOrder.get(index) * 11, 160)}ms`);
      }
      if (isFlagged && !isMine && !wrongFlag) {
        button.classList.add('flagged');
        button.append(createFlagMark(flagAnimation?.index === index && flagAnimation.kind === 'add'));
      } else if (flagAnimation?.index === index && flagAnimation.kind === 'remove' && !isOpen) {
        button.append(createFlagMark(false, true));
      }
      if (isMine) {
        button.classList.add('opened', 'mine-revealed', hit ? 'startled' : 'sleeping');
        const art = document.createElement('span');
        art.className = 'mine-art';
        const image = document.createElement('img');
        image.src = hit ? './assets/startled.png' : './assets/sleeping.png';
        image.alt = '';
        art.append(image);
        if (hit) {
          const rays = document.createElement('span');
          rays.className = 'wake-rays';
          rays.textContent = '✦';
          art.append(rays);
        } else {
          const zzz = document.createElement('span');
          zzz.className = 'sleep-zzz';
          zzz.textContent = 'Zzz';
          art.append(zzz);
        }
        button.append(art);
      }
      if (wrongFlag) {
        button.classList.add('wrong-flag');
        button.append(createFlagMark());
        const cross = document.createElement('span');
        cross.className = 'wrong-mark';
        cross.setAttribute('aria-hidden', 'true');
        cross.textContent = '×';
        button.append(cross);
      }
      if (hintTarget?.index === index && !isOpen) button.classList.add(hintTarget.kind === 'safe' ? 'hint-safe' : 'hint-mine');
      button.disabled = state.status === 'generating' || terminal;
      boardEl.append(button);
    }
    if (focusIndex !== undefined) boardEl.querySelector(`[data-index="${focusIndex}"]`)?.focus({ preventScroll: true });
  }

  function stopWorker() {
    if (worker) worker.terminate();
    worker = null;
    requestId++;
  }

  function showGenerationError(message) {
    stopWorker();
    generationError = message;
    state.status = 'ready';
    state.firstCell = null;
    state.seed = null;
    state.attempt = null;
    state.mines = [];
    state.numbers = [];
    state.hitIndex = null;
    state.opened = Array(size() ** 2).fill(false);
    save();
    render();
  }

  function startWorker() {
    stopWorker();
    generationError = '';
    const thisRequest = requestId;
    try {
      worker = new Worker('./solver-worker.js');
      worker.onmessage = (event) => {
        const message = event.data || {};
        if (message.requestId !== thisRequest) return;
        if (message.type === 'progress') {
          statusEl.textContent = `推測なしの盤面を準備中… ${message.attempt}回目`;
          return;
        }
        if (message.type === 'error') { showGenerationError(message.message); return; }
        if (message.type !== 'ready' || !message.layout) return;
        worker.terminate();
        worker = null;
        beginBoard(message.layout);
      };
      worker.onerror = () => showGenerationError('盤面の準備に失敗しました。条件は変えずに、もう一度お試しください。');
      worker.postMessage({ difficulty: state.difficulty, firstCell: state.firstCell, seed: state.seed, requestId: thisRequest });
    } catch (_) {
      showGenerationError('このブラウザーでは盤面を準備できませんでした。ページをHTTPサーバーから開いて、もう一度お試しください。');
    }
  }

  function startGeneration(firstCell) {
    state.status = 'generating';
    state.firstCell = firstCell;
    state.seed = seedForBoard();
    state.attempt = null;
    state.mines = [];
    state.numbers = [];
    state.hitIndex = null;
    state.opened = Array(size() ** 2).fill(false);
    save();
    render();
    startWorker();
  }

  function beginBoard(generated) {
    if (generated.difficulty !== state.difficulty || generated.firstCell !== state.firstCell || generated.mines.length !== hamCount()) {
      showGenerationError('盤面の条件が一致しませんでした。条件は変えずに、もう一度お試しください。');
      return;
    }
    state.status = 'playing';
    state.mines = generated.mines.slice();
    state.numbers = generated.numbers.slice();
    state.attempt = generated.attempt;
    state.opened = Array(size() ** 2).fill(false);
    const revealed = Logic.openRegion(layout(), state.firstCell, new Set(), bitSet(state.flags));
    state.opened = boolArrayFrom(new Set(revealed));
    revealSequence = revealed;
    if (Logic.checkWin(size(), hamCount(), revealed)) state.status = 'won';
    save();
    render();
    playSfx(revealed.length > 1 ? 'cascade' : 'reveal');
    clearRevealAnimation();
    if (state.status === 'won') finishWin();
  }

  function clearRevealAnimation() {
    window.setTimeout(() => { revealSequence = null; }, 260);
  }

  function setOpened(openSet) { state.opened = boolArrayFrom(openSet); }
  function flaggedSet() { return bitSet(state.flags); }
  function openedSet() { return bitSet(state.opened); }
  function mineSet() { return new Set(state.mines); }

  function handleCellAction(index) {
    if (state.status === 'ready') {
      if (mode === 'flag') toggleFlag(index);
      else if (!state.flags[index]) startGeneration(index);
      return;
    }
    if (state.status !== 'playing') return;
    if (mode === 'flag') { toggleFlag(index); return; }
    openOrChord(index);
  }

  function toggleFlag(index) {
    if (!['ready', 'playing'].includes(state.status) || state.opened[index]) return;
    const adding = !state.flags[index];
    state.flags[index] = adding;
    generationError = '';
    hintTarget = null;
    flagAnimation = { index, kind: adding ? 'add' : 'remove' };
    save();
    render();
    playSfx(adding ? 'flag' : 'unflag');
    window.setTimeout(() => {
      if (flagAnimation?.index === index) {
        const wasRemoving = flagAnimation.kind === 'remove';
        flagAnimation = null;
        if (wasRemoving) render();
      }
    }, 170);
  }

  function openOrChord(index) {
    if (!state.opened[index]) {
      if (state.flags[index]) return;
      if (mineSet().has(index)) { finishLoss(index, []); return; }
      revealFrom(index);
      return;
    }
    const number = state.numbers[index];
    if (!number) return;
    const opened = openedSet();
    const flags = flaggedSet();
    const targets = Logic.getChordCandidates(size(), index, number, opened, flags);
    if (targets.length) revealChord(targets);
  }

  function revealFrom(index) {
    const opened = openedSet();
    const newlyOpened = Logic.openRegion(layout(), index, opened, flaggedSet());
    if (!newlyOpened.length) return;
    state.opened = boolArrayFrom(opened);
    revealSequence = newlyOpened;
    hintTarget = null;
    if (Logic.checkWin(size(), hamCount(), opened)) {
      state.status = 'won';
      save();
      render();
      playSfx('clear');
      clearRevealAnimation();
      window.setTimeout(showWinDialog, 340);
      return;
    }
    save();
    render();
    playSfx(newlyOpened.length > 1 ? 'cascade' : 'reveal');
    clearRevealAnimation();
  }

  function revealChord(targets) {
    const mines = mineSet();
    const hit = targets.find((index) => mines.has(index));
    const opened = openedSet();
    const newlyOpened = [];
    for (const index of targets) {
      if (mines.has(index)) continue;
      newlyOpened.push(...Logic.openRegion(layout(), index, opened, flaggedSet()));
    }
    state.opened = boolArrayFrom(opened);
    revealSequence = newlyOpened;
    hintTarget = null;
    if (hit !== undefined) { finishLoss(hit, newlyOpened); return; }
    if (!newlyOpened.length) return;
    if (Logic.checkWin(size(), hamCount(), opened)) {
      state.status = 'won';
      save();
      render();
      playSfx('clear');
      clearRevealAnimation();
      window.setTimeout(showWinDialog, 340);
      return;
    }
    save();
    render();
    playSfx('cascade');
    clearRevealAnimation();
  }

  function finishLoss(hitIndex, newlyOpened) {
    const opened = openedSet();
    for (const index of newlyOpened || []) opened.add(index);
    state.opened = boolArrayFrom(opened);
    state.status = 'lost';
    state.hitIndex = hitIndex;
    hintTarget = null;
    revealSequence = newlyOpened || [];
    save();
    render();
    playSfx('wake');
    window.setTimeout(() => playSfx('loss'), 150);
    window.setTimeout(showLossDialog, 480);
  }

  function finishWin() {
    state.status = 'won';
    save();
    render();
    playSfx('clear');
    window.setTimeout(showWinDialog, 300);
  }

  function showWinDialog() {
    if (state.status !== 'won' || resultDialog.open) return;
    resultDialog.dataset.result = 'win';
    $('#result-art').src = './assets/sleeping-group.png';
    $('#result-art').alt = '寄り添って眠る3匹のキンクマハムスター';
    $('#result-eyebrow').textContent = 'PUZZLE CLEAR';
    $('#result-title').textContent = 'みんなぐっすり';
    $('#result-copy').textContent = 'ハムスターを起こさずにクリア！';
    $('#result-retry').textContent = '同じ難易度でもう一度';
    $('#result-new').textContent = '難易度を選ぶ';
    resultDialog.showModal();
  }

  function showLossDialog() {
    if (state.status !== 'lost' || resultDialog.open) return;
    resultDialog.dataset.result = 'loss';
    $('#result-art').src = './assets/startled.png';
    $('#result-art').alt = '驚いて目を覚ましたキンクマハムスター';
    $('#result-eyebrow').textContent = 'OOPS';
    $('#result-title').textContent = '起こしちゃった！';
    $('#result-copy').textContent = 'ほかのハムスターは、まだぐっすり。';
    $('#result-retry').textContent = '同じ盤面で再挑戦';
    $('#result-new').textContent = '新しい盤面';
    resultDialog.showModal();
  }

  function newBoard(difficulty = state.difficulty) {
    stopWorker();
    state = freshState(difficulty, state.soundEnabled);
    generationError = '';
    revealSequence = null;
    flagAnimation = null;
    hintTarget = null;
    if (resultDialog.open) resultDialog.close();
    if (restartDialog.open) restartDialog.close();
    if (confirmDialog.open) confirmDialog.close();
    save();
    render();
  }

  function replaySameBoard() {
    if (!hasLayout() || state.firstCell === null) { newBoard(state.difficulty); return; }
    const savedLayout = { size: size(), hamsterCount: hamCount(), mines: state.mines.slice(), numbers: state.numbers.slice() };
    const firstCell = state.firstCell;
    state.status = 'playing';
    state.hitIndex = null;
    state.opened = Array(size() ** 2).fill(false);
    state.flags = Array(size() ** 2).fill(false);
    const opened = new Set();
    const reveal = Logic.openRegion(savedLayout, firstCell, opened, flaggedSet());
    state.opened = boolArrayFrom(opened);
    revealSequence = reveal;
    hintTarget = null;
    if (resultDialog.open) resultDialog.close();
    save();
    render();
    playSfx(reveal.length > 1 ? 'cascade' : 'reveal');
    clearRevealAnimation();
  }

  function updateHintCopy(item, kind) {
    const row = Math.floor(item.index / size()) + 1;
    const col = item.index % size() + 1;
    const reason = item.reason;
    let explanation;
    if (reason.type === 'all-safe') {
      explanation = reason.source?.kind === 'clue' && reason.source.number === 0
        ? '数字0の周りにハムスターはいません。'
        : '数字の条件から、このマスは安全と分かります。';
    } else if (reason.type === 'all-hamsters') {
      explanation = reason.source?.kind === 'clue'
        ? `数字${reason.source.number}の周りの残りマスには、ハムスターがいます。`
        : '残りのハムスター数から、このマスにいると分かります。';
    } else if (reason.type === 'subset-safe') explanation = '数字の候補範囲を比べると、このマスは安全と分かります。';
    else if (reason.type === 'subset-hamsters') explanation = '数字の候補範囲を比べると、このマスにいると分かります。';
    else explanation = '見えている数字と残りのハムスター数から分かります。';
    return { title: `${row}行${col}列は${kind === 'safe' ? '安全' : 'ハムスター'}`, copy: explanation };
  }

  function showHint() {
    if (state.status !== 'playing') {
      $('#hint-title').textContent = 'ヒントはありません';
      $('#hint-copy').textContent = '最初のマスを開くと、確実に分かるマスを探します。';
      hintTarget = null;
      hintDialog.showModal();
      playSfx('hint');
      return;
    }
    const deduction = Logic.deduce(layout(), openedSet());
    const safe = deduction.safe.find((item) => !state.opened[item.index]);
    const hamster = deduction.mines.find((item) => !state.opened[item.index]);
    const target = safe ? { ...safe, kind: 'safe' } : hamster ? { ...hamster, kind: 'mine' } : null;
    if (!target) {
      $('#hint-title').textContent = '今はヒントがありません';
      $('#hint-copy').textContent = deduction.contradiction
        ? '数字とフラグの状態を確認してください。フラグはヒントの判定には使っていません。'
        : 'この盤面から確実に分かる未開放マスはありません。';
      hintTarget = null;
    } else {
      hintTarget = { index: target.index, kind: target.kind };
      const copy = updateHintCopy(target, target.kind);
      $('#hint-title').textContent = copy.title;
      $('#hint-copy').textContent = copy.copy;
    }
    render();
    hintDialog.showModal();
    playSfx('hint');
  }

  function dirtyBoard() {
    return state.status !== 'ready' || state.flags.some(Boolean);
  }

  function requestDifficulty(difficulty) {
    if (!DIFFICULTIES[difficulty] || difficulty === state.difficulty) return;
    if (!dirtyBoard()) { newBoard(difficulty); playSfx('mode'); return; }
    pendingDifficulty = difficulty;
    $('#confirm-copy').textContent = `今の盤面と途中経過は保存されず、${DIFFICULTIES[difficulty].label}を始めます。`;
    difficultySelect.value = state.difficulty;
    confirmDialog.showModal();
  }

  function enterBoard() {
    const query = new URLSearchParams(window.location.search);
    const requested = query.get('difficulty');
    if (DIFFICULTIES[requested] && requested !== state.difficulty && !dirtyBoard()) state = freshState(requested, state.soundEnabled);
    render();
    if (state.status === 'generating') startWorker();
    if (state.status === 'won') showWinDialog();
    if (state.status === 'lost') showLossDialog();
  }

  boardEl.addEventListener('click', (event) => {
    const cell = event.target.closest('.cell');
    if (!cell || event.button !== 0) return;
    primeAudio();
    handleCellAction(Number(cell.dataset.index));
  });
  boardEl.addEventListener('contextmenu', (event) => {
    const cell = event.target.closest('.cell');
    if (!cell) return;
    event.preventDefault();
    if (event.button !== 2) return;
    primeAudio();
    toggleFlag(Number(cell.dataset.index));
  });
  modeOpenButton.addEventListener('click', () => {
    if (mode === 'open') return;
    mode = 'open';
    updateMode();
    playSfx('mode');
  });
  modeFlagButton.addEventListener('click', () => {
    if (mode === 'flag') return;
    mode = 'flag';
    updateMode();
    playSfx('mode');
  });
  hintButton.addEventListener('click', showHint);
  $('#restart-button').addEventListener('click', () => { primeAudio(); playSfx('button'); restartDialog.showModal(); });
  $('#same-board-button').addEventListener('click', () => { playSfx('button'); restartDialog.close(); replaySameBoard(); });
  $('#new-board-button').addEventListener('click', () => { playSfx('button'); newBoard(state.difficulty); });
  $('#result-retry').addEventListener('click', () => {
    playSfx('button');
    if (state.status === 'lost') replaySameBoard();
    else newBoard(state.difficulty);
  });
  $('#result-new').addEventListener('click', () => {
    playSfx('button');
    if (state.status === 'lost') newBoard(state.difficulty);
    else { resultDialog.close(); difficultySelect.focus(); }
  });
  $('#settings-button').addEventListener('click', () => { primeAudio(); playSfx('button'); settingsDialog.showModal(); });
  $('#sound-toggle').addEventListener('change', (event) => updateSoundSetting(event.target.checked));
  difficultySelect.addEventListener('change', (event) => { primeAudio(); playSfx('button'); requestDifficulty(event.target.value); });
  $('#confirm-cancel').addEventListener('click', () => { playSfx('button'); pendingDifficulty = null; confirmDialog.close(); difficultySelect.value = state.difficulty; });
  $('#confirm-accept').addEventListener('click', () => {
    playSfx('button');
    const next = pendingDifficulty;
    pendingDifficulty = null;
    if (next) newBoard(next);
    else confirmDialog.close();
  });
  document.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => {
    playSfx('button');
    const dialog = document.getElementById(button.dataset.close);
    if (dialog) dialog.close();
  }));
  [hintDialog, restartDialog, settingsDialog].forEach((dialog) => dialog.addEventListener('cancel', () => playSfx('button')));
  confirmDialog.addEventListener('cancel', (event) => { event.preventDefault(); pendingDifficulty = null; confirmDialog.close(); difficultySelect.value = state.difficulty; playSfx('button'); });
  resultDialog.addEventListener('cancel', (event) => { event.preventDefault(); });
  window.addEventListener('resize', updateBoardNote, { passive: true });

  load();
  if (!Array.isArray(state.opened) || state.opened.length !== size() ** 2) state.opened = Array(size() ** 2).fill(false);
  if (!Array.isArray(state.flags) || state.flags.length !== size() ** 2) state.flags = Array(size() ** 2).fill(false);
  enterBoard();
  save();
  window.HamSweeper = {
    getState: () => ({ ...state, mines: state.mines.slice(), numbers: state.numbers.slice(), opened: state.opened.slice(), flags: state.flags.slice(), mode }),
    hint: () => Logic.deduce(layout(), openedSet()),
    toggleFlag,
    open: openOrChord,
    newBoard
  };
})();

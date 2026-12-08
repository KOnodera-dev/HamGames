(() => {
  'use strict';

  const STORAGE_KEY = 'hamdoku-save-v1';
  const LIFE_COUNT = 3;
  const COLORS = ['#e8bd4d', '#f5a9c9', '#64b8dd', '#65b9b3', '#a9d68e', '#ad8bc8', '#f39b62', '#83a3db', '#d98689', '#c5a879'];
  const $ = (selector) => document.querySelector(selector);
  const boardEl = $('#board');
  const levelEl = $('#level-number');
  const seedsEl = $('#seeds');
  const statusEl = $('#status-message');
  const faceEl = $('#hamster-face');
  const hintDialog = $('#hint-dialog');
  let level = 1;
  let puzzle;
  let pieces = [];
  let marks = [];
  let lives = LIFE_COUNT;
  let completed = false;
  let pendingTap = 0;
  let pointerSession = null;
  let previousTap = null;
  let hintTarget = null;
  let soundEnabled = true;
  let audioContext;
  let feedbackTimer;

  function sound(kind) {
    if (!soundEnabled) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      audioContext ||= new Audio();
      if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
      const notes = { mark: [520], place: [520, 780], mistake: [240, 180], clear: [523, 659, 784] }[kind];
      const start = audioContext.currentTime;
      notes.forEach((frequency, i) => {
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        const time = start + i * .085;
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(frequency, time);
        gain.gain.setValueAtTime(.0001, time);
        gain.gain.exponentialRampToValueAtTime(.045, time + .015);
        gain.gain.exponentialRampToValueAtTime(.0001, time + .13);
        oscillator.connect(gain); gain.connect(audioContext.destination);
        oscillator.start(time); oscillator.stop(time + .14);
      });
    } catch (_) { /* Sound is optional when audio is unavailable. */ }
  }

  function animateCell(index, name) {
    boardEl.querySelector(`[data-index="${index}"]`)?.classList.add(name);
  }

  function placementSparkle(index) {
    const cell = boardEl.querySelector(`[data-index="${index}"]`);
    if (!cell || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const layer = $('#placement-effects');
    const boardRect = layer.getBoundingClientRect();
    const rect = cell.getBoundingClientRect();
    const burst = document.createElement('div');
    burst.className = 'placement-burst';
    burst.style.left = `${rect.left - boardRect.left + rect.width / 2}px`;
    burst.style.top = `${rect.top - boardRect.top + rect.height / 2}px`;
    burst.style.setProperty('--spark-color', COLORS[puzzle.regions[index]]);
    for (let i = 0; i < 12; i++) {
      const particle = document.createElement('span');
      const angle = i * Math.PI * 2 / 12;
      const distance = rect.width * (.45 + (i % 3) * .18);
      particle.style.setProperty('--dx', `${Math.cos(angle) * distance}px`);
      particle.style.setProperty('--dy', `${Math.sin(angle) * distance + rect.height * .28}px`);
      particle.style.animationDelay = `${(i % 4) * .025}s`;
      burst.append(particle);
    }
    layer.append(burst);
    window.setTimeout(() => burst.remove(), 950);
  }

  function rngFor(seed) {
    let state = seed >>> 0;
    return () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function shuffle(array, random) {
    for (let i = array.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
  }

  function sizeForLevel(currentLevel) {
    return Math.min(10, 4 + Math.floor((currentLevel - 1) / 3));
  }

  function neighbours(index, size, diagonal = true) {
    const row = Math.floor(index / size);
    const col = index % size;
    const result = [];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        if (!diagonal && Math.abs(dr) + Math.abs(dc) !== 1) continue;
        const r = row + dr;
        const c = col + dc;
        if (r >= 0 && r < size && c >= 0 && c < size) result.push(r * size + c);
      }
    }
    return result;
  }

  function makeSolution(size, random) {
    const columns = Array(size).fill(-1);
    function place(row) {
      if (row === size) return columns.slice();
      const choices = shuffle(Array.from({ length: size }, (_, col) => col), random);
      for (const col of choices) {
        if (columns.slice(0, row).includes(col)) continue;
        if (row > 0 && Math.abs(columns[row - 1] - col) <= 1) continue;
        columns[row] = col;
        const result = place(row + 1);
        if (result) return result;
      }
      columns[row] = -1;
      return null;
    }
    return place(0);
  }

  function makeRegions(size, solution, random) {
    const region = Array(size * size).fill(-1);
    const frontier = [];
    for (let row = 0; row < size; row++) {
      const index = row * size + solution[row];
      region[index] = row;
      frontier.push({ index, color: row });
    }
    while (region.includes(-1)) {
      const pick = Math.floor(random() * frontier.length);
      const entry = frontier[pick];
      const open = neighbours(entry.index, size, false).filter((n) => region[n] === -1);
      if (!open.length) {
        frontier.splice(pick, 1);
        continue;
      }
      const next = open[Math.floor(random() * open.length)];
      region[next] = entry.color;
      frontier.push({ index: next, color: entry.color });
    }
    return region;
  }

  function countSolutions(size, regions, fixed, limit = 2) {
    const byRow = Array(size).fill(null);
    for (const index of fixed) byRow[Math.floor(index / size)] = index % size;
    const usedCols = new Set();
    const usedRegions = new Set();
    const solution = Array(size).fill(-1);
    let count = 0;
    function search(row) {
      if (count >= limit) return;
      if (row === size) { count++; return; }
      const choices = byRow[row] === null ? Array.from({ length: size }, (_, c) => c) : [byRow[row]];
      for (const col of choices) {
        const region = regions[row * size + col];
        if (usedCols.has(col) || usedRegions.has(region)) continue;
        if (row > 0 && Math.abs(solution[row - 1] - col) <= 1) continue;
        solution[row] = col;
        usedCols.add(col);
        usedRegions.add(region);
        search(row + 1);
        usedCols.delete(col);
        usedRegions.delete(region);
        solution[row] = -1;
      }
    }
    search(0);
    return count;
  }

  function createPuzzle(currentLevel) {
    const size = sizeForLevel(currentLevel);
    const random = rngFor(currentLevel * 87103 + 2047);
    for (let attempt = 0; attempt < 50; attempt++) {
      const solution = makeSolution(size, random);
      const regions = makeRegions(size, solution, random);
      const clueOrder = shuffle(solution.map((col, row) => row * size + col), random);
      let fixed = [];
      let unique = false;
      const startAt = Math.max(0, Math.floor(size / 4) - 1);
      const maxClues = size <= 4 ? size - 1 : size - 3;
      for (let clues = startAt; clues <= maxClues; clues++) {
        fixed = clueOrder.slice(0, clues);
        if (countSolutions(size, regions, fixed) === 1) { unique = true; break; }
      }
      if (!unique) continue;
      return { size, solution: solution.map((col, row) => row * size + col), regions, fixed };
    }
    throw new Error('一意に解ける盤面を作れませんでした');
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ level, pieces, marks, lives, completed, soundEnabled }));
    } catch (_) { /* Private browsing or a full storage area: keep playing in memory. */ }
  }

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved && Number.isInteger(saved.level) && saved.level > 0) {
        soundEnabled = saved.soundEnabled !== false;
        level = saved.level;
        puzzle = createPuzzle(level);
        const length = puzzle.size * puzzle.size;
        pieces = Array.isArray(saved.pieces) && saved.pieces.length === length ? saved.pieces.map((v) => Number.isInteger(v) && v === 1 ? 1 : 0) : Array(length).fill(0);
        marks = Array.isArray(saved.marks) && saved.marks.length === length ? saved.marks.map((v) => Number.isInteger(v) && v === 1 ? 1 : 0) : Array(length).fill(0);
        for (let index = 0; index < length; index++) {
          if (pieces[index] && !puzzle.solution.includes(index)) { pieces[index] = 0; marks[index] = 1; }
          if (puzzle.solution.includes(index)) marks[index] = 0;
        }
        for (const index of puzzle.fixed) pieces[index] = 1;
        lives = Number.isInteger(saved.lives) ? Math.max(0, Math.min(LIFE_COUNT, saved.lives)) : LIFE_COUNT;
        completed = puzzle.solution.every((index) => pieces[index]);
      } else resetPuzzle();
    } catch (_) { resetPuzzle(); }
  }

  function resetPuzzle() {
    puzzle = createPuzzle(level);
    pieces = Array(puzzle.size * puzzle.size).fill(0);
    marks = Array(puzzle.size * puzzle.size).fill(0);
    for (const index of puzzle.fixed) pieces[index] = 1;
    lives = LIFE_COUNT;
    completed = false;
    save();
  }

  function render() {
    const { size, regions, fixed } = puzzle;
    levelEl.textContent = String(level);
    boardEl.style.setProperty('--size', size);
    boardEl.setAttribute('aria-label', `${size}かける${size}の盤面`);
    seedsEl.innerHTML = Array.from({ length: LIFE_COUNT }, (_, i) => `<span class="seed${i >= lives ? ' used' : ''}" aria-hidden="true"><img src="./assets/seed.png" alt=""></span>`).join('');
    seedsEl.setAttribute('aria-label', `のこり ${lives} 回`);
    const progress = $('#region-progress');
    progress.replaceChildren(...Array.from({ length: size }, (_, region) => {
      const dot = document.createElement('span');
      const placed = pieces.some((value, index) => value && regions[index] === region);
      dot.className = `region-dot${placed ? ' placed' : ''}`;
      dot.style.setProperty('--region-color', COLORS[region]);
      dot.setAttribute('aria-label', `${region + 1}番目の色 ${placed ? '配置済み' : '未配置'}`);
      if (placed) { const image = document.createElement('img'); image.src = './assets/normal.png'; image.alt = ''; dot.append(image); }
      return dot;
    }));
    boardEl.replaceChildren();
    const colorByRegion = COLORS.slice(0, size);
    for (let index = 0; index < size * size; index++) {
      const row = Math.floor(index / size);
      const col = index % size;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'cell';
      button.dataset.index = String(index);
      button.style.setProperty('--region-color', colorByRegion[regions[index]]);
      button.setAttribute('role', 'gridcell');
      button.setAttribute('aria-label', `${row + 1}行${col + 1}列${pieces[index] ? ' ハムスター' : marks[index] ? ' ×印' : ' 空き'}`);
      if (fixed.includes(index)) button.classList.add('fixed');
      if (pieces[index]) {
        button.classList.add('hamster');
        const image = document.createElement('img');
        image.src = completed ? './assets/happy.png' : './assets/normal.png';
        image.alt = fixed.includes(index) ? 'はじめからいるハムスター' : 'ハムスター';
        button.append(image);
      } else if (marks[index]) button.classList.add('marked');
      button.disabled = completed || lives === 0;
      boardEl.append(button);
    }
    if (completed) {
      statusEl.textContent = 'ステージクリア！';
      faceEl.src = './assets/clear.png';
    } else if (lives === 0) {
      statusEl.textContent = 'ライフがなくなりました';
      faceEl.src = './assets/sad.png';
    } else {
      statusEl.textContent = '';
      faceEl.src = './assets/normal.png';
    }
    $('#retry-button').hidden = lives !== 0;
    $('#hint-button').disabled = completed || lives === 0;
  }

  function markCell(index) {
    if (completed || lives === 0 || puzzle.fixed.includes(index) || pieces[index]) return;
    marks[index] = marks[index] ? 0 : 1;
    save(); render();
    if (marks[index]) animateCell(index, 'mark-enter');
    sound('mark');
  }

  function conflicts(index) {
    const row = Math.floor(index / puzzle.size);
    const col = index % puzzle.size;
    const region = puzzle.regions[index];
    for (let other = 0; other < pieces.length; other++) {
      if (!pieces[other] || other === index) continue;
      const otherRow = Math.floor(other / puzzle.size);
      const otherCol = other % puzzle.size;
      if (otherRow === row) return '同じ行には1匹だけです';
      if (otherCol === col) return '同じ列には1匹だけです';
      if (puzzle.regions[other] === region) return '同じ色には1匹だけです';
      if (Math.abs(otherRow - row) <= 1 && Math.abs(otherCol - col) <= 1) return 'ハムスター同士は斜めも含めて隣接できません';
    }
    return '';
  }

  function placeHamster(index) {
    if (completed || lives === 0 || puzzle.fixed.includes(index)) return;
    if (pieces[index]) return;
    const reason = conflicts(index);
    if (reason || !puzzle.solution.includes(index)) {
      marks[index] = 1;
      lives--;
      window.clearTimeout(feedbackTimer);
      render();
      statusEl.textContent = reason || '正解位置ではありません';
      faceEl.src = './assets/sad.png';
      const cell = boardEl.querySelector(`[data-index="${index}"]`);
      cell?.classList.add('wrong');
      seedsEl.children[lives]?.classList.add('seed-lost');
      faceEl.classList.add('face-mistake');
      sound('mistake');
      if (typeof navigator !== 'undefined') navigator.vibrate?.(35);
      save();
      feedbackTimer = window.setTimeout(() => { faceEl.classList.remove('face-mistake'); render(); }, 1000);
      return;
    }
    pieces[index] = 1;
    marks[index] = 0;
    if (puzzle.solution.every((solutionIndex) => pieces[solutionIndex])) {
      completed = true;
      save(); render(); animateCell(index, 'hamster-enter'); sound('clear'); showClear();
    } else {
      save(); render(); animateCell(index, 'hamster-enter');
      $('#region-progress').children[puzzle.regions[index]]?.classList.add('progress-enter');
      placementSparkle(index); sound('place');
    }
  }

  function flushPendingTap() {
    if (!pendingTap) return;
    window.clearTimeout(pendingTap);
    pendingTap = 0;
    if (previousTap) markCell(previousTap.index);
    previousTap = null;
  }

  function swipeSegment(session, x, y) {
    const rect = boardEl.getBoundingClientRect();
    const step = Math.max(1, rect.width / puzzle.size / 4);
    const steps = Math.max(1, Math.ceil(Math.hypot(x - session.lastX, y - session.lastY) / step));
    let changed = false;
    for (let n = 0; n <= steps; n++) {
      const px = session.lastX + (x - session.lastX) * n / steps;
      const py = session.lastY + (y - session.lastY) * n / steps;
      const cell = document.elementFromPoint(px, py)?.closest?.('.cell');
      if (!cell || !boardEl.contains(cell)) continue;
      const index = Number(cell.dataset.index);
      if (session.visited.has(index)) continue;
      session.visited.add(index);
      if (!marks[index] && !pieces[index] && !puzzle.fixed.includes(index) && lives > 0 && !completed) {
        marks[index] = 1;
        changed = true;
      }
    }
    session.lastX = x;
    session.lastY = y;
    if (changed) { save(); render(); }
  }

  boardEl.addEventListener('pointerdown', (event) => {
    const cell = event.target.closest('.cell');
    if (!cell || cell.disabled || event.button > 0 || pointerSession) return;
    event.preventDefault();
    pointerSession = { id: event.pointerId, index: Number(cell.dataset.index), startX: event.clientX, startY: event.clientY, lastX: event.clientX, lastY: event.clientY, moved: false, visited: new Set() };
    boardEl.setPointerCapture?.(event.pointerId);
  });

  function movePointer(event) {
    if (!pointerSession || pointerSession.id !== event.pointerId) return;
    const session = pointerSession;
    const points = event.getCoalescedEvents?.() || [];
    for (const point of [...points, event]) {
      if (!session.moved && Math.hypot(point.clientX - session.startX, point.clientY - session.startY) > 8) {
        flushPendingTap();
        session.moved = true;
      }
      if (session.moved) swipeSegment(session, point.clientX, point.clientY);
    }
  }
  boardEl.addEventListener('pointermove', movePointer);

  boardEl.addEventListener('pointerup', (event) => {
    if (!pointerSession || pointerSession.id !== event.pointerId) return;
    movePointer(event);
    const session = pointerSession;
    pointerSession = null;
    if (session.moved) return;
    const now = Date.now();
    if (previousTap && pendingTap && previousTap.index === session.index && now - previousTap.time < 260) {
      window.clearTimeout(pendingTap);
      pendingTap = 0;
      previousTap = null;
      placeHamster(session.index);
    } else {
      flushPendingTap();
      previousTap = { index: session.index, time: now };
      pendingTap = window.setTimeout(() => {
        markCell(session.index);
        pendingTap = 0;
        previousTap = null;
      }, 260);
    }
  });

  boardEl.addEventListener('pointercancel', () => { pointerSession = null; });
  boardEl.addEventListener('keydown', (event) => {
    const cell = event.target.closest('.cell');
    if (!cell || cell.disabled) return;
    if (event.key === 'Enter') { event.preventDefault(); markCell(Number(cell.dataset.index)); }
    if (event.key === ' ') { event.preventDefault(); placeHamster(Number(cell.dataset.index)); }
  });

  function findHint() {
    const occupied = pieces.map((value, index) => value ? index : -1).filter((index) => index >= 0);
    if (!occupied.length) return null;
    const forbidden = new Set();
    for (const index of occupied) {
      const row = Math.floor(index / puzzle.size);
      const col = index % puzzle.size;
      for (let c = 0; c < puzzle.size; c++) forbidden.add(row * puzzle.size + c);
      for (let r = 0; r < puzzle.size; r++) forbidden.add(r * puzzle.size + col);
      for (let i = 0; i < puzzle.regions.length; i++) if (puzzle.regions[i] === puzzle.regions[index]) forbidden.add(i);
      for (const near of neighbours(index, puzzle.size, true)) forbidden.add(near);
    }
    const candidate = [...forbidden].find((index) => {
      if (pieces[index] || puzzle.fixed.includes(index) || marks[index]) return false;
      const row = Math.floor(index / puzzle.size);
      const col = index % puzzle.size;
      return occupied.some((other) => {
        const otherRow = Math.floor(other / puzzle.size);
        const otherCol = other % puzzle.size;
        return row === otherRow || col === otherCol || puzzle.regions[index] === puzzle.regions[other] || (Math.abs(row - otherRow) <= 1 && Math.abs(col - otherCol) <= 1);
      });
    });
    if (candidate === undefined) return null;
    const row = Math.floor(candidate / puzzle.size) + 1;
    const col = candidate % puzzle.size + 1;
    const source = occupied.find((other) => {
      const otherRow = Math.floor(other / puzzle.size);
      const otherCol = other % puzzle.size;
      return row - 1 === otherRow || col - 1 === otherCol || puzzle.regions[candidate] === puzzle.regions[other] || (Math.abs(row - 1 - otherRow) <= 1 && Math.abs(col - 1 - otherCol) <= 1);
    });
    const sourceRow = Math.floor(source / puzzle.size) + 1;
    const sourceCol = source % puzzle.size + 1;
    let copy;
    if (Math.floor(candidate / puzzle.size) === Math.floor(source / puzzle.size)) copy = `${sourceRow}行にはすでにハムスターがいるため、このマスは候補から外せます。`;
    else if (candidate % puzzle.size === source % puzzle.size) copy = `${sourceCol}列にはすでにハムスターがいるため、このマスは候補から外せます。`;
    else if (puzzle.regions[candidate] === puzzle.regions[source]) copy = '同じ色にはすでにハムスターがいるため、このマスは候補から外せます。';
    else copy = 'ハムスターの斜め隣は候補から外せます。';
    return { index: candidate, title: `${row}行${col}列に×をつける`, copy };
  }

  $('#hint-button').addEventListener('click', () => {
    const hint = findHint();
    if (!hint) {
      $('#hint-title').textContent = 'ヒントはありません';
      $('#hint-copy').textContent = '配置済みのハムスターから候補を絞れる場合にヒントを表示します。';
      $('#apply-hint-button').hidden = true;
      hintTarget = null;
    } else {
      hintTarget = hint.index;
      $('#hint-title').textContent = hint.title;
      $('#hint-copy').textContent = hint.copy;
      $('#apply-hint-button').hidden = false;
    }
    const spotlight = $('#hint-spotlight');
    spotlight.hidden = hintTarget === null;
    if (hintTarget !== null) {
      const target = boardEl.querySelector(`[data-index="${hintTarget}"]`);
      const rect = target.getBoundingClientRect();
      Object.assign(spotlight.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, background: COLORS[puzzle.regions[hintTarget]] });
    }
    hintDialog.showModal();
  });

  $('#apply-hint-button').addEventListener('click', () => {
    if (hintTarget !== null) { markCell(hintTarget); closeModal(hintDialog); }
  });

  function showClear() {
    const box = $('#confetti');
    const shades = ['#f3bd42', '#ee92b5', '#69badd', '#70c1a5', '#f49a3b'];
    box.replaceChildren(...Array.from({ length: 42 }, (_, i) => {
      const piece = document.createElement('span');
      piece.style.left = `${Math.random() * 100}%`;
      piece.style.background = shades[i % shades.length];
      piece.style.animationDelay = `${Math.random() * 0.7}s`;
      return piece;
    }));
    $('#clear-dialog').showModal();
  }

  $('#next-level-button').addEventListener('click', () => {
    $('#clear-dialog').close();
    level++;
    resetPuzzle();
    render();
    const area = document.querySelector('.game-area');
    area.classList.remove('level-enter');
    void area.offsetWidth;
    area.classList.add('level-enter');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  const confirmDialog = $('#confirm-dialog');
  let confirmAction = null;
  function closeModal(dialog, afterClose) {
    if (!dialog.open || dialog.classList.contains('closing')) return;
    dialog.classList.add('closing');
    const finish = () => {
      dialog.classList.remove('closing');
      dialog.close();
      if (afterClose) afterClose();
    };
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) finish();
    else window.setTimeout(finish, 160);
  }
  function askConfirm(kind) {
    flushPendingTap();
    const all = kind === 'all';
    $('#confirm-title').textContent = all ? 'はじめから' : 'ステージのやり直し';
    $('#confirm-copy').textContent = all ? 'すべての進捗をリセットしますか？' : 'このステージを最初からやり直しますか？';
    $('#confirm-accept').textContent = all ? 'リセット' : 'やり直す';
    confirmAction = kind;
    confirmDialog.showModal();
  }
  $('#restart-button').addEventListener('click', () => askConfirm('stage'));
  $('#retry-button').addEventListener('click', () => askConfirm('stage'));
  $('#settings-button').addEventListener('click', () => { flushPendingTap(); $('#settings-dialog').showModal(); });
  $('#sound-toggle').addEventListener('change', (event) => { soundEnabled = event.target.checked; save(); });
  document.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => closeModal(document.getElementById(button.dataset.close))));
  $('#reset-progress-button').addEventListener('click', () => askConfirm('all'));
  [hintDialog, $('#settings-dialog')].forEach((dialog) => dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeModal(dialog);
  }));
  $('#clear-dialog').addEventListener('cancel', (event) => event.preventDefault());
  $('#confirm-cancel').addEventListener('click', () => { confirmAction = null; closeModal(confirmDialog); });
  confirmDialog.addEventListener('cancel', (event) => { event.preventDefault(); confirmAction = null; closeModal(confirmDialog); });
  $('#confirm-accept').addEventListener('click', () => {
    const action = confirmAction;
    if (!action) return;
    confirmAction = null;
    closeModal(confirmDialog, () => {
      window.clearTimeout(feedbackTimer);
      if (action === 'all') { level = 1; $('#settings-dialog').close(); }
      resetPuzzle();
      render();
    });
  });

  load();
  $('#sound-toggle').checked = soundEnabled;
  render();
  if (completed) showClear();
  window.HamDoku = { getState: () => ({ level, size: puzzle.size, solution: puzzle.solution.slice(), regions: puzzle.regions.slice(), fixed: puzzle.fixed.slice(), pieces: pieces.slice(), marks: marks.slice(), lives, completed, unique: countSolutions(puzzle.size, puzzle.regions, puzzle.fixed) === 1 }) };
})();

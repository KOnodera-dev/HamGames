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
  const stageCaptionEl = $('#stage-caption');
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
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ level, pieces, marks, lives, completed }));
    } catch (_) { /* Private browsing or a full storage area: keep playing in memory. */ }
  }

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved && Number.isInteger(saved.level) && saved.level > 0) {
        level = saved.level;
        puzzle = createPuzzle(level);
        const length = puzzle.size * puzzle.size;
        pieces = Array.isArray(saved.pieces) && saved.pieces.length === length ? saved.pieces.map((v) => Number.isInteger(v) && v === 1 ? 1 : 0) : Array(length).fill(0);
        marks = Array.isArray(saved.marks) && saved.marks.length === length ? saved.marks.map((v) => Number.isInteger(v) && v === 1 ? 1 : 0) : Array(length).fill(0);
        for (const index of puzzle.fixed) pieces[index] = 1;
        lives = Number.isInteger(saved.lives) ? Math.max(0, Math.min(LIFE_COUNT, saved.lives)) : LIFE_COUNT;
        completed = !!saved.completed;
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
    seedsEl.innerHTML = Array.from({ length: LIFE_COUNT }, (_, i) => `<span class="seed${i >= lives ? ' used' : ''}" aria-hidden="true">🌻</span>`).join('');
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
      button.setAttribute('aria-label', `${row + 1}行${col + 1}列${pieces[index] ? ' ハムちゃん' : marks[index] ? ' ×印' : ' 空き'}`);
      if (fixed.includes(index)) button.classList.add('fixed');
      if (pieces[index]) {
        button.classList.add('hamster');
        const image = document.createElement('img');
        image.src = completed ? './assets/happy.png' : './assets/normal.png';
        image.alt = fixed.includes(index) ? 'はじめからいるハムちゃん' : 'ハムちゃん';
        button.append(image);
      } else if (marks[index]) button.classList.add('marked');
      button.disabled = completed || lives === 0;
      boardEl.append(button);
    }
    if (completed) {
      statusEl.textContent = 'みんなのおうちが決まったよ！';
      faceEl.src = './assets/clear.png';
      stageCaptionEl.textContent = 'おめでとう！';
    } else if (lives === 0) {
      statusEl.textContent = 'だいじょうぶ。もう一度やってみよう';
      faceEl.src = './assets/sad.png';
      stageCaptionEl.textContent = 'ゆっくり、もう一度';
    } else {
      statusEl.textContent = lives === LIFE_COUNT ? 'ハムちゃんをお引っ越しさせよう' : `あと${lives}回チャレンジできるよ`;
      faceEl.src = './assets/normal.png';
      stageCaptionEl.textContent = 'ゆっくり考えてね';
    }
    $('#retry-button').hidden = lives !== 0;
    $('#hint-button').disabled = completed || lives === 0;
  }

  function markCell(index) {
    if (completed || lives === 0 || puzzle.fixed.includes(index) || pieces[index]) return;
    marks[index] = marks[index] ? 0 : 1;
    save(); render();
  }

  function conflicts(index) {
    const row = Math.floor(index / puzzle.size);
    const col = index % puzzle.size;
    const region = puzzle.regions[index];
    for (let other = 0; other < pieces.length; other++) {
      if (!pieces[other] || other === index) continue;
      const otherRow = Math.floor(other / puzzle.size);
      const otherCol = other % puzzle.size;
      if (otherRow === row) return '同じ行には1匹だけだよ';
      if (otherCol === col) return '同じ列には1匹だけだよ';
      if (puzzle.regions[other] === region) return '同じ色のエリアには1匹だけだよ';
      if (Math.abs(otherRow - row) <= 1 && Math.abs(otherCol - col) <= 1) return 'ななめも含めて、となり同士はおやすみ';
    }
    return '';
  }

  function placeHamster(index) {
    if (completed || lives === 0 || puzzle.fixed.includes(index)) return;
    if (pieces[index]) { pieces[index] = 0; save(); render(); return; }
    const reason = conflicts(index);
    if (reason) {
      lives--;
      statusEl.textContent = reason;
      faceEl.src = './assets/sad.png';
      const cell = boardEl.querySelector(`[data-index="${index}"]`);
      cell?.classList.add('wrong');
      save();
      window.setTimeout(render, 1000);
      return;
    }
    pieces[index] = 1;
    marks[index] = 0;
    const count = pieces.filter(Boolean).length;
    if (count === puzzle.size) {
      completed = true;
      save(); render(); showClear();
    } else {
      save(); render();
    }
  }

  function cellFromPoint(x, y) {
    return document.elementFromPoint(x, y)?.closest?.('.cell') || null;
  }

  boardEl.addEventListener('pointerdown', (event) => {
    const cell = event.target.closest('.cell');
    if (!cell || cell.disabled || event.button > 0) return;
    event.preventDefault();
    pointerSession = { id: event.pointerId, index: Number(cell.dataset.index), lastIndex: Number(cell.dataset.index), startX: event.clientX, startY: event.clientY, moved: false };
    boardEl.setPointerCapture?.(event.pointerId);
  });

  boardEl.addEventListener('pointermove', (event) => {
    if (!pointerSession || pointerSession.id !== event.pointerId) return;
    if (!pointerSession.moved && Math.hypot(event.clientX - pointerSession.startX, event.clientY - pointerSession.startY) > 8) {
      pointerSession.moved = true;
      markCell(pointerSession.index);
    }
    if (!pointerSession.moved) return;
    const cell = cellFromPoint(event.clientX, event.clientY);
    if (!cell || cell.disabled) return;
    const index = Number(cell.dataset.index);
    if (index !== pointerSession.lastIndex) {
      markCell(index);
      pointerSession.lastIndex = index;
    }
  });

  boardEl.addEventListener('pointerup', (event) => {
    if (!pointerSession || pointerSession.id !== event.pointerId) return;
    const session = pointerSession;
    pointerSession = null;
    if (session.moved) { previousTap = null; return; }
    const now = Date.now();
    if (previousTap && pendingTap && previousTap.index === session.index && now - previousTap.time < 260) {
      window.clearTimeout(pendingTap);
      pendingTap = 0;
      previousTap = null;
      placeHamster(session.index);
    } else {
      if (pendingTap) {
        window.clearTimeout(pendingTap);
        if (previousTap) markCell(previousTap.index);
        pendingTap = 0;
      }
      previousTap = { index: session.index, time: now };
      pendingTap = window.setTimeout(() => {
        markCell(session.index);
        pendingTap = 0;
        previousTap = null;
      }, 260);
    }
  });

  boardEl.addEventListener('pointercancel', () => {
    pointerSession = null;
    if (pendingTap) window.clearTimeout(pendingTap);
    pendingTap = 0;
    previousTap = null;
  });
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
    if (Math.floor(candidate / puzzle.size) === Math.floor(source / puzzle.size)) copy = `ハムちゃんのいる${sourceRow}行は1匹だけ。ここは候補から外せるよ。`;
    else if (candidate % puzzle.size === source % puzzle.size) copy = `ハムちゃんのいる${sourceCol}列は1匹だけ。ここは候補から外せるよ。`;
    else if (puzzle.regions[candidate] === puzzle.regions[source]) copy = '同じ色のエリアには1匹だけ。ここは候補から外せるよ。';
    else copy = 'ハムちゃんのななめのおとなりはおやすみ。ここは候補から外せるよ。';
    return { index: candidate, title: `${row}行${col}列に×をつけよう`, copy };
  }

  $('#hint-button').addEventListener('click', () => {
    const hint = findHint();
    if (!hint) {
      $('#hint-title').textContent = 'まずは1匹お引っ越し';
      $('#hint-copy').textContent = 'ハムちゃんを盤面に置くと、行・列・色やおとなりのルールから候補をしぼれるよ。';
      $('#apply-hint-button').hidden = true;
      hintTarget = null;
    } else {
      hintTarget = hint.index;
      $('#hint-title').textContent = hint.title;
      $('#hint-copy').textContent = hint.copy;
      $('#apply-hint-button').hidden = false;
    }
    hintDialog.showModal();
  });

  $('#apply-hint-button').addEventListener('click', () => {
    if (hintTarget !== null) { markCell(hintTarget); hintDialog.close(); }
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
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  $('#restart-button').addEventListener('click', () => {
    if (window.confirm('このレベルを最初からやり直す？')) { resetPuzzle(); render(); }
  });
  $('#retry-button').addEventListener('click', () => { resetPuzzle(); render(); });
  $('#settings-button').addEventListener('click', () => $('#settings-dialog').showModal());
  document.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => document.getElementById(button.dataset.close).close()));
  $('#reset-progress-button').addEventListener('click', () => {
    if (window.confirm('レベルと進み具合をすべてリセットする？')) {
      level = 1;
      resetPuzzle();
      $('#settings-dialog').close();
      render();
    }
  });

  load();
  render();
  if (completed) showClear();
  window.HamDoku = { getState: () => ({ level, size: puzzle.size, solution: puzzle.solution.slice(), regions: puzzle.regions.slice(), fixed: puzzle.fixed.slice(), pieces: pieces.slice(), marks: marks.slice(), lives, completed, unique: countSolutions(puzzle.size, puzzle.regions, puzzle.fixed) === 1 }) };
})();

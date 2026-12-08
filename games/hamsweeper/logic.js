((root, factory) => {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.HamSweeperLogic = api;
})(typeof self !== 'undefined' ? self : globalThis, () => {
  'use strict';

  const DIFFICULTIES = Object.freeze({
    easy: Object.freeze({ key: 'easy', label: 'やさしい', size: 8, hamsters: 10 }),
    normal: Object.freeze({ key: 'normal', label: 'ふつう', size: 9, hamsters: 14 }),
    hard: Object.freeze({ key: 'hard', label: 'むずかしい', size: 10, hamsters: 18 })
  });

  function neighbors(index, size) {
    const row = Math.floor(index / size);
    const col = index % size;
    const found = [];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const r = row + dr;
        const c = col + dc;
        if (r >= 0 && r < size && c >= 0 && c < size) found.push(r * size + c);
      }
    }
    return found;
  }

  function countAdjacent(size, mines, index) {
    let count = 0;
    for (const neighbor of neighbors(index, size)) if (mines.has(neighbor)) count++;
    return count;
  }

  function numbersFor(size, mines) {
    return Array.from({ length: size * size }, (_, index) => mines.has(index) ? -1 : countAdjacent(size, mines, index));
  }

  function seededRandom(seed) {
    let state = (seed >>> 0) || 0x6d2b79f5;
    return () => {
      state += 0x6d2b79f5;
      let value = state;
      value = Math.imul(value ^ (value >>> 15), value | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }

  function candidateFor(difficultyKey, firstCell, seed, attempt = 0) {
    const difficulty = DIFFICULTIES[difficultyKey];
    if (!difficulty || !Number.isInteger(firstCell) || firstCell < 0 || firstCell >= difficulty.size ** 2) return null;
    const { size, hamsters: hamsterCount } = difficulty;
    const firstRow = Math.floor(firstCell / size);
    const firstCol = firstCell % size;
    const available = [];
    for (let index = 0; index < size * size; index++) {
      const row = Math.floor(index / size);
      const col = index % size;
      if (Math.abs(row - firstRow) <= 1 && Math.abs(col - firstCol) <= 1) continue;
      available.push(index);
    }
    if (available.length < hamsterCount) return null;

    const attemptSeed = (seed + Math.imul(attempt + 1, 0x9e3779b9)) >>> 0;
    const random = seededRandom(attemptSeed);
    for (let i = available.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [available[i], available[j]] = [available[j], available[i]];
    }
    const mines = new Set(available.slice(0, hamsterCount));
    return {
      difficulty: difficultyKey,
      size,
      hamsterCount,
      firstCell,
      seed: seed >>> 0,
      attempt,
      mines: [...mines].sort((a, b) => a - b),
      numbers: numbersFor(size, mines)
    };
  }

  function openRegion(layout, start, opened = new Set(), flags = new Set(), knownMines = new Set()) {
    const mines = layout.mines instanceof Set ? layout.mines : new Set(layout.mines);
    const newlyOpened = [];
    const queue = [start];
    const queued = new Set(queue);
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const index = queue[cursor];
      if (opened.has(index) || flags.has(index) || knownMines.has(index) || mines.has(index)) continue;
      opened.add(index);
      newlyOpened.push(index);
      if (layout.numbers[index] !== 0) continue;
      for (const next of neighbors(index, layout.size)) {
        if (!opened.has(next) && !queued.has(next) && !flags.has(next) && !knownMines.has(next) && !mines.has(next)) {
          queued.add(next);
          queue.push(next);
        }
      }
    }
    return newlyOpened;
  }

  function getChordCandidates(size, index, number, opened, flags) {
    const neighborsOfCell = neighbors(index, size);
    if (neighborsOfCell.filter((cell) => flags.has(cell)).length !== number) return [];
    return neighborsOfCell.filter((cell) => !opened.has(cell) && !flags.has(cell));
  }

  function deduce(layout, openedValues, knownMineValues = new Set()) {
    const opened = openedValues instanceof Set ? openedValues : new Set(openedValues);
    const knownMines = knownMineValues instanceof Set ? knownMineValues : new Set(knownMineValues);
    const { size, hamsterCount } = layout;
    const cellCount = size * size;
    const baseConstraints = [];
    const addConstraint = (cells, need, reason) => {
      if (!cells.length) return need === 0;
      if (need < 0 || need > cells.length) return false;
      baseConstraints.push({ cells, need, reason });
      return true;
    };

    if ([...knownMines].some((index) => !Number.isInteger(index) || index < 0 || index >= cellCount || opened.has(index))) {
      return { contradiction: true, safe: [], mines: [] };
    }
    const covered = [];
    for (let index = 0; index < cellCount; index++) if (!opened.has(index) && !knownMines.has(index)) covered.push(index);
    if (!addConstraint(covered, hamsterCount - knownMines.size, { kind: 'global' })) {
      return { contradiction: true, safe: [], mines: [] };
    }

    for (const index of opened) {
      const number = layout.numbers[index];
      if (!Number.isInteger(number) || number < 0) continue;
      const adjacent = neighbors(index, size);
      const knownAdjacent = adjacent.filter((cell) => knownMines.has(cell)).length;
      const unknown = adjacent.filter((cell) => !opened.has(cell) && !knownMines.has(cell));
      if (!addConstraint(unknown, number - knownAdjacent, { kind: 'clue', index, number })) {
        return { contradiction: true, safe: [], mines: [] };
      }
    }

    const assignments = new Map();
    let contradiction = false;
    const assign = (cell, value, reason) => {
      const existing = assignments.get(cell);
      if (existing && existing.value !== value) { contradiction = true; return false; }
      if (existing) return false;
      assignments.set(cell, { value, reason });
      return true;
    };
    const subsetOf = (small, large) => {
      if (small.length > large.length) return false;
      const largeSet = new Set(large);
      return small.every((cell) => largeSet.has(cell));
    };

    for (let round = 0; round <= cellCount && !contradiction; round++) {
      const reduced = [];
      const seen = new Map();
      for (const constraint of baseConstraints) {
        let need = constraint.need;
        const cells = [];
        for (const cell of constraint.cells) {
          if (opened.has(cell)) continue;
          const assigned = assignments.get(cell);
          if (assigned) need -= assigned.value;
          else cells.push(cell);
        }
        if (need < 0 || need > cells.length) { contradiction = true; break; }
        if (!cells.length) continue;
        const key = cells.join(',');
        const prior = seen.get(key);
        if (prior) {
          if (prior.need !== need) contradiction = true;
          continue;
        }
        const item = { cells, need, reason: constraint.reason };
        seen.set(key, item);
        reduced.push(item);
      }
      if (contradiction) break;

      let changed = false;
      for (const constraint of reduced) {
        if (constraint.need === 0 || constraint.need === constraint.cells.length) {
          const value = constraint.need === 0 ? 0 : 1;
          for (const cell of constraint.cells) {
            changed = assign(cell, value, { type: value ? 'all-hamsters' : 'all-safe', source: constraint.reason }) || changed;
          }
        }
      }
      if (contradiction) break;

      // If one clue's candidates are contained inside another's, their
      // difference has an exact remaining hamster count.
      for (let i = 0; i < reduced.length && !contradiction; i++) {
        const small = reduced[i];
        for (let j = 0; j < reduced.length && !contradiction; j++) {
          const large = reduced[j];
          if (i === j || small.cells.length >= large.cells.length || !subsetOf(small.cells, large.cells)) continue;
          const smallSet = new Set(small.cells);
          const difference = large.cells.filter((cell) => !smallSet.has(cell));
          const need = large.need - small.need;
          if (need < 0 || need > difference.length) { contradiction = true; break; }
          if (!difference.length || (need !== 0 && need !== difference.length)) continue;
          const value = need === 0 ? 0 : 1;
          const reason = { type: value ? 'subset-hamsters' : 'subset-safe', source: [small.reason, large.reason] };
          for (const cell of difference) changed = assign(cell, value, reason) || changed;
        }
      }
      if (!changed) break;
    }

    if (contradiction) return { contradiction: true, safe: [], mines: [] };
    const safe = [];
    const mines = [];
    for (const [index, assignment] of assignments) {
      (assignment.value === 0 ? safe : mines).push({ index, reason: assignment.reason });
    }
    return { contradiction: false, safe, mines };
  }

  function solveWithoutGuess(layout, firstCell = layout.firstCell) {
    const allMines = layout.mines instanceof Set ? layout.mines : new Set(layout.mines);
    const opened = new Set();
    const knownMines = new Set();
    if (allMines.has(firstCell)) return { solvable: false, opened: [], knownMines: [] };
    openRegion(layout, firstCell, opened, new Set(), knownMines);

    for (let step = 0; step <= layout.size * layout.size; step++) {
      if (opened.size === layout.size * layout.size - layout.hamsterCount) {
        return { solvable: true, opened: [...opened], knownMines: [...knownMines] };
      }
      const result = deduce(layout, opened, knownMines);
      if (result.contradiction) return { solvable: false, opened: [...opened], knownMines: [...knownMines] };
      let progressed = false;
      for (const item of result.mines) {
        if (!knownMines.has(item.index)) {
          if (!allMines.has(item.index)) return { solvable: false, opened: [...opened], knownMines: [...knownMines] };
          knownMines.add(item.index);
          progressed = true;
        }
      }
      const safe = result.safe.filter((item) => !opened.has(item.index));
      for (const item of safe) {
        if (allMines.has(item.index)) return { solvable: false, opened: [...opened], knownMines: [...knownMines] };
        const count = openRegion(layout, item.index, opened, new Set(), knownMines);
        if (count.length) progressed = true;
      }
      if (!progressed) return { solvable: false, opened: [...opened], knownMines: [...knownMines] };
    }
    return { solvable: false, opened: [...opened], knownMines: [...knownMines] };
  }

  function isGuessFree(layout, firstCell = layout.firstCell) {
    return solveWithoutGuess(layout, firstCell).solvable;
  }

  function checkWin(size, hamsterCount, opened) {
    const openedSet = opened instanceof Set ? opened : new Set(opened);
    return openedSet.size === size * size - hamsterCount;
  }

  function createReadySave(difficulty = 'easy', soundEnabled = true) {
    const safeDifficulty = DIFFICULTIES[difficulty] ? difficulty : 'easy';
    const cellCount = DIFFICULTIES[safeDifficulty].size ** 2;
    return {
      version: 1,
      difficulty: safeDifficulty,
      soundEnabled: soundEnabled !== false,
      status: 'ready',
      firstCell: null,
      seed: null,
      attempt: null,
      mines: [],
      opened: Array(cellCount).fill(false),
      flags: Array(cellCount).fill(false),
      hitIndex: null
    };
  }

  function normalizeSave(value) {
    if (!value || value.version !== 1 || !DIFFICULTIES[value.difficulty] || typeof value.soundEnabled !== 'boolean') return null;
    const difficulty = DIFFICULTIES[value.difficulty];
    const size = difficulty.size;
    const cellCount = size * size;
    const status = ['ready', 'generating', 'playing', 'won', 'lost'].includes(value.status) ? value.status : null;
    if (!status) return null;
    const save = { ...createReadySave(difficulty.key, value.soundEnabled), status };
    if (status === 'ready') {
      if (Array.isArray(value.opened) && value.opened.length === cellCount && value.opened.every((bit) => typeof bit === 'boolean')) save.opened = value.opened.slice();
      if (Array.isArray(value.flags) && value.flags.length === cellCount && value.flags.every((bit) => typeof bit === 'boolean')) save.flags = value.flags.slice();
      return save;
    }

    if (!Number.isInteger(value.firstCell) || value.firstCell < 0 || value.firstCell >= cellCount) return null;
    if (!Array.isArray(value.opened) || value.opened.length !== cellCount || !value.opened.every((bit) => typeof bit === 'boolean')) return null;
    if (!Array.isArray(value.flags) || value.flags.length !== cellCount || !value.flags.every((bit) => typeof bit === 'boolean')) return null;
    save.firstCell = value.firstCell;
    save.opened = value.opened.slice();
    save.flags = value.flags.slice();
    save.seed = Number.isInteger(value.seed) ? value.seed >>> 0 : null;
    if (status === 'generating') return save.seed === null ? null : save;

    if (!Array.isArray(value.mines) || value.mines.length !== difficulty.hamsters ||
        !value.mines.every((index) => Number.isInteger(index) && index >= 0 && index < cellCount) ||
        new Set(value.mines).size !== difficulty.hamsters) return null;
    const mineSet = new Set(value.mines);
    const firstRow = Math.floor(save.firstCell / size);
    const firstCol = save.firstCell % size;
    if ([...mineSet].some((index) => Math.abs(Math.floor(index / size) - firstRow) <= 1 && Math.abs(index % size - firstCol) <= 1)) return null;
    if (!Array.isArray(value.opened) || value.opened.length !== cellCount || !value.opened.every((bit) => typeof bit === 'boolean')) return null;
    if (!Array.isArray(value.flags) || value.flags.length !== cellCount || !value.flags.every((bit) => typeof bit === 'boolean')) return null;
    save.mines = [...mineSet];
    save.numbers = numbersFor(size, mineSet);
    save.flags = value.flags.map((flag, index) => flag && !save.opened[index]);
    save.attempt = Number.isInteger(value.attempt) ? value.attempt : null;
    save.hitIndex = Number.isInteger(value.hitIndex) ? value.hitIndex : null;

    if (save.opened.some((open, index) => open && mineSet.has(index))) return null;
    if (status === 'lost' && (!Number.isInteger(save.hitIndex) || !mineSet.has(save.hitIndex))) return null;
    if (status === 'won' && !checkWin(size, difficulty.hamsters, save.opened.map((open, index) => open ? index : -1).filter((index) => index >= 0))) return null;
    return save;
  }

  return {
    DIFFICULTIES,
    neighbors,
    countAdjacent,
    numbersFor,
    candidateFor,
    openRegion,
    getChordCandidates,
    deduce,
    solveWithoutGuess,
    isGuessFree,
    checkWin,
    createReadySave,
    normalizeSave
  };
});

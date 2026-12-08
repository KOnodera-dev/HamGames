const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Logic = require('../games/hamsweeper/logic.js');

const root = path.join(__dirname, '..');
const gameDir = path.join(root, 'games', 'hamsweeper');

function generatedBoard(difficulty, firstCell, seed) {
  for (let attempt = 0; attempt < 320; attempt++) {
    const board = Logic.candidateFor(difficulty, firstCell, seed, attempt);
    if (Logic.isGuessFree(board)) return board;
  }
  throw new Error(`${difficulty} の検証済み盤面を320回以内に生成できませんでした`);
}

for (const [key, difficulty] of Object.entries(Logic.DIFFICULTIES)) {
  const board = generatedBoard(key, 0, 20261209);
  assert.equal(board.size, difficulty.size);
  assert.equal(board.mines.length, difficulty.hamsters);
  assert.equal(board.numbers.length, difficulty.size ** 2);
  assert.equal(board.numbers[0], 0, '初手の周囲8マスを含め安全なので初手は必ず0');
  const safeArea = [board.firstCell, ...Logic.neighbors(board.firstCell, board.size)];
  assert(safeArea.every((cell) => !board.mines.includes(cell)), '初手と周囲8マスは安全');
  assert(Logic.isGuessFree(board), '採用する盤面は推測なしで解ける');
  for (let cell = 0; cell < board.numbers.length; cell++) {
    const expected = board.mines.includes(cell) ? -1 : Logic.neighbors(cell, board.size).filter((near) => board.mines.includes(near)).length;
    assert.equal(board.numbers[cell], expected, '盤面の数字は隣接ハムスター数と一致');
  }
  for (let sample = 1; sample <= 10; sample++) {
    const sampled = generatedBoard(key, 0, sample * 7919);
    assert(Logic.isGuessFree(sampled), `${key} の別シードも320回以内で推測不要`);
  }
}

const baseBoard = {
  size: 3,
  hamsterCount: 1,
  firstCell: 0,
  mines: [8],
  numbers: Logic.numbersFor(3, new Set([8]))
};
assert.deepEqual(Logic.neighbors(0, 3), [1, 3, 4]);
const region = new Set();
assert.deepEqual(Logic.openRegion(baseBoard, 0, region), [0, 1, 3, 4, 2, 5, 6, 7]);
assert.equal(region.size, 8, '0の空白領域が連続して安全な範囲を開く');
const forced = Logic.deduce(baseBoard, new Set([0]));
assert.deepEqual(forced.safe.map((entry) => entry.index).sort((a, b) => a - b), [1, 3, 4]);
const finalCell = Logic.deduce(baseBoard, new Set([0, 1, 2, 3, 4, 5, 6, 7]));
assert.deepEqual(finalCell.mines.map((entry) => entry.index), [8], '最後の未開放マスをハムスターと推論');
assert(Logic.deduce(baseBoard, new Set([0])).safe.some((entry) => entry.index === 1), 'ユーザーのフラグ情報を渡さず安全性を判定');

const numberCell = 4;
assert.equal(baseBoard.numbers[numberCell], 1);
assert.deepEqual(Logic.getChordCandidates(3, numberCell, 1, new Set([numberCell]), new Set([8])), [0, 1, 2, 3, 5, 6, 7]);
assert.deepEqual(Logic.getChordCandidates(3, numberCell, 1, new Set([numberCell]), new Set()), [], 'フラグ数が違う場合はチョードしない');
assert.equal(Logic.checkWin(3, 1, [0, 1, 2, 3, 4, 5, 6, 7]), true);
assert.equal(Logic.checkWin(3, 1, [0, 1, 2, 3, 4, 5, 6]), false);

const ready = Logic.createReadySave('normal', false);
assert.equal(ready.status, 'ready');
assert.equal(ready.opened.length, 81);
assert.equal(ready.flags.length, 81);
assert.equal(Logic.normalizeSave(ready).soundEnabled, false);
const savedLayout = generatedBoard('easy', 0, 17);
const playingSave = {
  ...Logic.createReadySave('easy', true),
  status: 'playing',
  firstCell: savedLayout.firstCell,
  seed: 17,
  attempt: savedLayout.attempt,
  mines: savedLayout.mines,
  opened: Array(64).fill(false),
  flags: Array(64).fill(false)
};
playingSave.opened[0] = true;
const restored = Logic.normalizeSave(playingSave);
assert.equal(restored.status, 'playing');
assert.deepEqual(restored.mines, savedLayout.mines);
assert.deepEqual(restored.numbers, savedLayout.numbers);
assert.equal(Logic.normalizeSave({ ...playingSave, mines: [...playingSave.mines, 1] }), null, '破損した保存盤面を復元しない');
assert.equal(Logic.normalizeSave({ ...playingSave, opened: playingSave.opened.map((_, i) => i === savedLayout.mines[0]) }), null, '開いたハムスターがある不正セーブを拒否');
assert.equal(Logic.normalizeSave({ ...playingSave, status: 'won', opened: Array(64).fill(true) }), null, 'ハムスターを含む誤ったクリア状態を拒否');

class FakeElement {
  constructor(tagName = 'div') {
    this.tagName = tagName;
    this.children = [];
    this.listeners = {};
    this.dataset = {};
    this.attributes = {};
    this.style = { setProperty() {} };
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.open = false;
    this.textContent = '';
    this.classNames = new Set();
    this.classList = {
      add: (...names) => names.forEach((name) => this.classNames.add(name)),
      remove: (...names) => names.forEach((name) => this.classNames.delete(name)),
      contains: (name) => this.classNames.has(name),
      toggle: (name, force) => {
        const shouldAdd = force === undefined ? !this.classNames.has(name) : force;
        if (shouldAdd) this.classNames.add(name); else this.classNames.delete(name);
        return shouldAdd;
      }
    };
  }
  set className(value) { this.classNames = new Set(String(value).split(/\s+/).filter(Boolean)); }
  get className() { return [...this.classNames].join(' '); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); }
  fire(name, event = {}) { for (const fn of this.listeners[name] || []) fn(event); }
  append(...children) { for (const child of children) { this.children.push(child); child.parent = this; } }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  closest(selector) { return selector === '.cell' && this.classList.contains('cell') ? this : null; }
  focus() {}
  showModal() { this.open = true; }
  close() { this.open = false; }
}

function makeGame(initialSave = null) {
  const ids = [
    'board', 'status-message', 'generation-spinner', 'generation-message', 'difficulty-select',
    'mode-open', 'mode-flag', 'hint-button', 'hint-dialog', 'restart-dialog', 'confirm-dialog',
    'settings-dialog', 'result-dialog', 'hint-title', 'hint-copy', 'ham-count', 'flag-count', 'sound-toggle', 'board-note',
    'status-face', 'restart-button', 'same-board-button', 'new-board-button', 'result-art',
    'result-eyebrow', 'result-title', 'result-copy', 'result-retry', 'result-new', 'settings-button', 'confirm-copy',
    'confirm-cancel', 'confirm-accept'
  ];
  const elements = Object.fromEntries(ids.map((id) => [id, new FakeElement(id)]));
  const statusCard = new FakeElement('section');
  const document = {
    activeElement: null,
    querySelector: (selector) => selector === '.status-card' ? statusCard : elements[selector.slice(1)],
    querySelectorAll: () => [],
    getElementById: (id) => elements[id],
    createElement: (tagName) => new FakeElement(tagName)
  };
  let stored = initialSave;
  const localStorage = {
    getItem: (key) => key === 'hamsweeper-save-v1' ? stored : null,
    setItem: (key, value) => { if (key === 'hamsweeper-save-v1') stored = value; }
  };
  class FakeWorker {
    constructor() { this.terminated = false; }
    postMessage(message) {
      setTimeout(() => {
        if (this.terminated) return;
        try {
          const board = generatedBoard(message.difficulty, message.firstCell, message.seed);
          this.onmessage?.({ data: { type: 'ready', requestId: message.requestId, layout: board } });
        } catch (error) {
          this.onmessage?.({ data: { type: 'error', requestId: message.requestId, message: error.message } });
        }
      }, 0);
    }
    terminate() { this.terminated = true; }
  }
  const window = {
    HamSweeperLogic: Logic,
    location: { search: '' },
    matchMedia: () => ({ matches: false }),
    setTimeout,
    clearTimeout,
    addEventListener() {}
  };
  vm.runInNewContext(fs.readFileSync(path.join(gameDir, 'game.js'), 'utf8'), {
    document,
    window,
    localStorage,
    Worker: FakeWorker,
    URLSearchParams,
    Uint32Array,
    Date,
    Math,
    JSON,
    Set,
    Map,
    Array,
    Number,
    String,
    Error,
    Promise
  });
  const clickCell = (index, button = 0) => {
    const cell = elements.board.children[index];
    let defaultPrevented = false;
    elements.board.fire(button === 2 ? 'contextmenu' : 'click', {
      target: cell,
      button,
      preventDefault() { defaultPrevented = true; }
    });
    return defaultPrevented;
  };
  return { elements, window, clickCell, saved: () => stored };
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function runWorker(data) {
  return new Promise((resolve) => {
    const self = {
      HamSweeperLogic: Logic,
      postMessage(message) {
        if (message.type === 'ready' || message.type === 'error') resolve(message);
      }
    };
    vm.runInNewContext(fs.readFileSync(path.join(gameDir, 'solver-worker.js'), 'utf8'), {
      self,
      importScripts() {},
      setTimeout
    });
    self.onmessage({ data });
  });
}

(async () => {
  const workerResult = await runWorker({ difficulty: 'hard', firstCell: 0, seed: 20261209, requestId: 41 });
  assert.equal(workerResult.type, 'ready');
  assert.equal(workerResult.requestId, 41);
  assert.equal(workerResult.layout.mines.length, 18);
  assert(Logic.isGuessFree(workerResult.layout));
  assert.equal((await runWorker({ difficulty: 'unknown', firstCell: 0, seed: 1, requestId: 42 })).type, 'error');

  const app = makeGame();
  assert.equal(app.window.HamSweeper.getState().status, 'ready');
  assert.equal(app.window.HamSweeper.getState().mode, 'open');
  assert.equal(app.elements['hint-button'].disabled, false, '初回盤面でもヒントの説明を開ける');
  app.elements['hint-button'].fire('click');
  assert.match(app.elements['hint-copy'].textContent, /最初のマス/);
  app.elements['hint-dialog'].close();
  app.elements['sound-toggle'].fire('change', { target: { checked: false } });
  assert.equal(JSON.parse(app.saved()).soundEnabled, false, '効果音設定を保存');
  assert.equal(app.clickCell(2, 2), true, '右クリックでブラウザーのコンテキストメニューを抑止');
  assert.equal(app.window.HamSweeper.getState().flags[2], true, 'PCの右クリック操作でフラグを置く');
  app.clickCell(2, 2);
  assert.equal(app.window.HamSweeper.getState().flags[2], false, 'PCの右クリック操作でフラグを外す');
  app.elements['mode-flag'].fire('click');
  app.clickCell(1);
  assert.equal(app.window.HamSweeper.getState().flags[1], true, 'モード切替でフラグを置ける');
  app.elements['mode-open'].fire('click');
  app.clickCell(0);
  await delay(80);
  let state = app.window.HamSweeper.getState();
  assert.equal(state.status, 'playing');
  assert.equal(state.mines.length, 10);
  assert.equal(state.flags[1], true);
  assert.equal(state.opened[0], true);
  assert.equal(state.opened[1], false, 'フラグのあるマスは自動展開でも開かない');
  assert.equal(JSON.parse(app.saved()).difficulty, 'easy');
  assert.equal(app.window.HamSweeper.hint().safe.some((hint) => hint.index === 1), true, '誤ったプレイヤーフラグを安全判定から除外しない');

  app.elements['mode-flag'].fire('click');
  app.clickCell(1);
  app.elements['mode-open'].fire('click');
  state = app.window.HamSweeper.getState();
  const boardSize = Logic.DIFFICULTIES[state.difficulty].size;
  const numbers = Logic.numbersFor(boardSize, new Set(state.mines));
  const chordCell = Array.from({ length: boardSize ** 2 }, (_, index) => index).find((index) => !state.mines.includes(index) && numbers[index] > 0 && Logic.neighbors(index, boardSize).some((near) => state.mines.includes(near)) && Logic.neighbors(index, boardSize).some((near) => !state.opened[near] && !state.mines.includes(near)));
  assert.notEqual(chordCell, undefined, 'チョード用の数字マスがある');
  if (!state.opened[chordCell]) app.window.HamSweeper.open(chordCell);
  const adjacentMines = Logic.neighbors(chordCell, boardSize).filter((index) => state.mines.includes(index));
  app.elements['mode-flag'].fire('click');
  for (const mine of adjacentMines) if (!app.window.HamSweeper.getState().flags[mine]) app.clickCell(mine);
  const openedBeforeChord = app.window.HamSweeper.getState().opened.filter(Boolean).length;
  app.elements['mode-open'].fire('click');
  app.clickCell(chordCell);
  state = app.window.HamSweeper.getState();
  assert.equal(state.status, 'playing', '正しいフラグ数のチョードでゲームは続く');
  assert(state.opened.filter(Boolean).length > openedBeforeChord, 'チョードで安全マスが開く');
  assert(state.mines.every((mine) => !state.opened[mine]), 'ヒントとチョードがハムスターを安全と誤判定しない');

  const lostLayout = state.mines.slice();
  const mineToWake = lostLayout.find((mine) => !state.flags[mine]);
  assert.notEqual(mineToWake, undefined);
  app.clickCell(mineToWake);
  state = app.window.HamSweeper.getState();
  assert.equal(state.status, 'lost');
  assert.equal(state.hitIndex, mineToWake);
  assert(state.mines.every((mine) => !state.opened[mine]));
  await delay(510);
  assert.equal(app.elements['result-dialog'].open, true);
  assert.equal(app.elements['result-art'].src, './assets/startled.png');
  app.elements['result-retry'].fire('click');
  state = app.window.HamSweeper.getState();
  assert.equal(state.status, 'playing');
  assert.deepEqual(state.mines, lostLayout, '再挑戦では同じ盤面を復元');
  assert.equal(state.flags.some(Boolean), false);

  const clearLayout = state.mines.slice();
  for (let index = 0; index < boardSize ** 2 && app.window.HamSweeper.getState().status === 'playing'; index++) {
    if (!clearLayout.includes(index)) app.window.HamSweeper.open(index);
  }
  state = app.window.HamSweeper.getState();
  assert.equal(state.status, 'won', '全ての安全マスを開くとクリア');
  await delay(360);
  assert.equal(app.elements['result-art'].src, './assets/sleeping-group.png');
  app.elements['restart-button'].fire('click');
  app.elements['same-board-button'].fire('click');
  state = app.window.HamSweeper.getState();
  assert.equal(state.status, 'playing');
  assert.deepEqual(state.mines, clearLayout, 'ヘッダーからも同じ盤面を再挑戦');
  const restoredApp = makeGame(app.saved());
  assert.deepEqual(restoredApp.window.HamSweeper.getState().mines, clearLayout, '途中経過を同じ盤面で復元');
  assert.equal(restoredApp.window.HamSweeper.getState().status, 'playing');
  restoredApp.elements['restart-button'].fire('click');
  restoredApp.elements['new-board-button'].fire('click');
  assert.equal(restoredApp.window.HamSweeper.getState().status, 'ready', '新しい盤面の選択で初手待ちに戻る');

  const html = fs.readFileSync(path.join(gameDir, 'index.html'), 'utf8');
  const gameJs = fs.readFileSync(path.join(gameDir, 'game.js'), 'utf8');
  const styles = fs.readFileSync(path.join(gameDir, 'styles.css'), 'utf8');
  const portal = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(html.includes('href="../../"'), 'HamSweeperから相対パスでポータルへ戻れる');
  assert(portal.includes('href="./games/hamsweeper/"') && portal.includes('./games/hamsweeper/assets/thumbnail.webp'), 'ポータルにサムネイル付きで掲載');
  assert(gameJs.includes("const STORAGE_KEY = 'hamsweeper-save-v1'"));
  for (const asset of ['sleeping.png', 'startled.png', 'sleeping-group.png', 'thumbnail.webp']) {
    assert(fs.existsSync(path.join(gameDir, 'assets', asset)), `${asset} が存在`);
  }
  for (const relative of ['./styles.css', './logic.js', './game.js', './assets/sleeping.png', './assets/startled.png', './assets/sleeping-group.png']) {
    assert(fs.existsSync(path.join(gameDir, 'index.html').replace(/index\.html$/, relative.slice(2))), `${relative} の参照先が存在`);
  }
  for (const [page, pagePath] of [[html, path.join(gameDir, 'index.html')], [portal, path.join(root, 'index.html')]]) {
    for (const match of page.matchAll(/(?:src|href)="([^"]+)"/g)) {
      const ref = match[1].split(/[?#]/, 1)[0];
      if (!ref || ref.startsWith('#') || /^https?:/.test(ref)) continue;
      assert(fs.existsSync(path.resolve(path.dirname(pagePath), ref)), `${ref} の参照先が存在`);
    }
  }
  assert(styles.includes('grid-template-columns: repeat(var(--size)') && styles.includes('aspect-ratio: 1'), '盤面が端末幅に合わせた正方形グリッド');
  assert(styles.includes('@media (max-width: 390px)') && styles.includes('100dvh'), 'スマートフォン向けレイアウトを定義');
  for (const asset of ['sleeping.png', 'startled.png', 'sleeping-group.png']) {
    const png = fs.readFileSync(path.join(gameDir, 'assets', asset));
    assert.equal(png[25], 6, `${asset} は透明背景を保つRGBA PNG`);
  }
  assert.equal(fs.readFileSync(path.join(gameDir, 'assets', 'thumbnail.webp')).subarray(0, 4).toString(), 'RIFF');
  assert(fs.readFileSync(path.join(gameDir, 'assets', 'thumbnail.webp')).subarray(8, 12).equals(Buffer.from('WEBP')));
  console.log('Passed: 3 difficulty layouts, safe first move, guess-free solving, clues and cascade, flags/chord, flag-independent hints, win/loss, same-board retry, save/restore, portal routes, and assets.');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const gameDir = path.join(root, 'games', 'hamdoku');

class Element {
  constructor(id = '') { this.id = id; this.children = []; this.listeners = {}; this.dataset = {}; this.style = { setProperty() {} }; this.flags = new Set(); this.classList = { add: x => this.flags.add(x), remove: x => this.flags.delete(x), contains: x => this.flags.has(x) }; }
  set className(x) { this.flags = new Set(x.split(/\s+/)); }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  fire(type, event = {}) { for (const fn of this.listeners[type] || []) fn(event); }
  setAttribute() {}
  append(el) { this.children.push(el); el.parent = this; }
  replaceChildren(...els) { this.children = []; els.forEach(el => this.append(el)); }
  set innerHTML(value) { this.children = Array.from({length: (value.match(/class="seed/g) || []).length}, () => new Element()); }
  querySelector(s) { const m = s.match(/data-index="(\d+)"/); return this.children.find(x => x.dataset.index === m?.[1]); }
  contains(el) { return this.children.includes(el); }
  closest() { return this; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 400, height: 400 }; }
  setPointerCapture() {}
  showModal() { this.open = true; this.openCount = (this.openCount || 0) + 1; }
  close() { this.open = false; }
  remove() {}
}
function makeApp(initial = null) {
  const ids = ['board','level-number','seeds','status-message','hamster-face','hint-dialog','settings-dialog','clear-dialog','confirm-dialog','confirm-title','confirm-copy','confirm-cancel','confirm-accept','retry-button','hint-button','apply-hint-button','hint-title','hint-copy','hint-spotlight','region-progress','placement-effects','confetti','next-level-button','restart-button','settings-button','reset-progress-button','sound-toggle'];
  const els = Object.fromEntries(ids.map(id => [id, new Element(id)]));
  let stored = initial;
  const doc = {
    querySelector: s => s === '.game-area' ? new Element() : els[s.slice(1)],
    querySelectorAll: () => [], getElementById: id => els[id], createElement: () => new Element(),
    elementFromPoint(x, y) {
      const size = app.window.HamDoku.getState().size;
      const col = Math.floor(x / (400 / size)), row = Math.floor(y / (400 / size));
      return col >= 0 && col < size && row >= 0 && row < size ? els.board.children[row * size + col] : null;
    }
  };
  let finishArrival;
  const win = {
    setTimeout(fn, ms) { if (ms === 300) { finishArrival = fn; return 0; } return setTimeout(fn, ms); },
    clearTimeout, scrollTo() {}, matchMedia: () => ({ matches: true })
  };
  const app = { els, window: win, saved: () => stored, finishArrival: () => finishArrival() };
  vm.runInNewContext(fs.readFileSync(path.join(gameDir, 'game.js'), 'utf8'), { document: doc, window: win, localStorage: { getItem: () => stored, setItem: (_, v) => { stored = v; } }, navigator: {}, Date, Math, JSON, Set, Array, Number, String, Error });
  app.event = (type, index, x, y) => els.board.fire(type, { pointerId: 1, button: 0, target: els.board.children[index], clientX: x, clientY: y, preventDefault() {} });
  app.tap = index => { const n = win.HamDoku.getState().size; const x = (index % n + .5) * 400 / n, y = (Math.floor(index / n) + .5) * 400 / n; app.event('pointerdown', index, x, y); app.event('pointerup', index, x, y); };
  app.swipe = (...indices) => indices.forEach((index, i) => {
    const size = win.HamDoku.getState().size;
    const x = (index % size + .5) * 400 / size;
    const y = (Math.floor(index / size) + .5) * 400 / size;
    app.event(i === 0 ? 'pointerdown' : i === indices.length - 1 ? 'pointerup' : 'pointermove', index, x, y);
  });
  app.doubleTap = index => { app.tap(index); app.tap(index); };
  app.key = (index, key) => els.board.fire('keydown', { target: els.board.children[index], key, preventDefault() {} });
  return app;
}
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
(async () => {
  const app = makeApp(); let state = app.window.HamDoku.getState();
  assert(state.unique);
  app.key(1, 'Enter');
  app.swipe(0, 3, 0);
  state = app.window.HamDoku.getState();
  assert.deepEqual(Array.from(state.marks.slice(0, 4)), [1,1,1,1], 'add preserves existing marks and fills intermediate cells on a fast swipe');
  app.key(2, 'Enter');
  app.swipe(0, 3, 0);
  assert.deepEqual(Array.from(app.window.HamDoku.getState().marks.slice(0, 4)), [0,0,0,0], 'erase preserves a blank and never toggles when revisiting cells');
  app.tap(0);
  app.swipe(0, 3);
  assert.deepEqual(Array.from(app.window.HamDoku.getState().marks.slice(0, 4)), [1,1,1,1], 'a tap followed by a drag does not place a hamster or flip swipe mode');
  assert.equal(app.window.HamDoku.getState().lives, 3);
  app.tap(0); await delay(285); assert.equal(app.window.HamDoku.getState().marks[0], 0, 'single tap removes mark');
  const solution = state.solution.find(i => !state.fixed.includes(i)); app.tap(solution); app.tap(solution);
  assert.equal(app.window.HamDoku.getState().pieces[solution], 1, 'double tap places hamster'); await delay(285);
  assert.equal(app.window.HamDoku.getState().marks[solution], 0, 'double tap leaves no pending mark');
  const rowStart = Math.floor(solution / 4) * 4;
  const rowEnd = rowStart + 3;
  const neighbor = solution === rowStart ? rowEnd : rowStart;
  const beforeHamsterSwipe = JSON.stringify(app.window.HamDoku.getState());
  app.swipe(solution, neighbor, solution);
  assert.equal(JSON.stringify(app.window.HamDoku.getState()), beforeHamsterSwipe, 'a swipe starting on a hamster changes nothing');
  app.swipe(neighbor, solution);
  assert.equal(app.window.HamDoku.getState().pieces[solution], 1, 'swipe preserves a placed hamster');
  const before = JSON.stringify(app.window.HamDoku.getState());
  app.els['restart-button'].fire('click'); assert(app.els['confirm-dialog'].open); app.els['confirm-cancel'].fire('click'); assert.equal(JSON.stringify(app.window.HamDoku.getState()), before, 'cancel preserves state');
  app.els['restart-button'].fire('click'); app.els['confirm-accept'].fire('click'); assert.equal(app.window.HamDoku.getState().level, 1); assert(!app.window.HamDoku.getState().marks.some(Boolean));
  app.key(1, 'Enter'); const restored = makeApp(app.saved()); assert.deepEqual(Array.from(restored.window.HamDoku.getState().marks), Array.from(app.window.HamDoku.getState().marks));
  const scoringApp = makeApp();
  let scoring = scoringApp.window.HamDoku.getState();
  const firstCorrect = scoring.solution.find(i => !scoring.fixed.includes(i));
  const correctRegion = scoring.regions[firstCorrect];
  assert.equal(scoringApp.els['region-progress'].children[correctRegion].children.length, 0, 'unplaced region uses a silhouette without an image');
  scoringApp.doubleTap(firstCorrect);
  scoring = scoringApp.window.HamDoku.getState();
  assert.equal(scoring.pieces[firstCorrect], 1, 'unique-solution cell is accepted');
  const progressImage = scoringApp.els['region-progress'].children[correctRegion].children[0];
  assert(progressImage && progressImage.src === './assets/normal.png', 'placed region switches to hamster image');
  assert.equal(scoring.lives, 3, 'correct placement costs no life');
  const occupied = scoring.pieces.map((v, i) => v ? i : -1).filter(i => i >= 0);
  const legalWrong = Array.from({length: scoring.size ** 2}, (_, i) => i).find(i => {
    if (scoring.solution.includes(i) || scoring.pieces[i]) return false;
    const r = Math.floor(i / scoring.size), c = i % scoring.size;
    return occupied.every(j => { const jr = Math.floor(j / scoring.size), jc = j % scoring.size; return r !== jr && c !== jc && scoring.regions[i] !== scoring.regions[j] && !(Math.abs(r-jr) <= 1 && Math.abs(c-jc) <= 1); });
  });
  assert.notEqual(legalWrong, undefined, 'puzzle includes a rule-legal incorrect cell');
  scoringApp.doubleTap(legalWrong);
  scoring = scoringApp.window.HamDoku.getState();
  assert.equal(scoring.pieces[legalWrong], 0, 'legal but incorrect cell is not placed');
  assert.equal(scoring.marks[legalWrong], 1, 'incorrect cell becomes an X');
  assert.equal(scoring.lives, 2, 'legal but incorrect placement costs one life');
  const violation = Array.from({length: scoring.size}, (_, col) => Math.floor(firstCorrect / scoring.size) * scoring.size + col).find(i => i !== firstCorrect && !scoring.pieces[i] && !scoring.fixed.includes(i));
  assert.notEqual(violation, undefined, 'row provides a rule-violating cell');
  scoringApp.doubleTap(violation);
  scoring = scoringApp.window.HamDoku.getState();
  assert.equal(scoring.pieces[violation], 0, 'rule-violating cell is not placed');
  assert.equal(scoring.marks[violation], 1, 'rule-violating cell becomes an X');
  assert.equal(scoring.lives, 1, 'rule-violating placement costs one life');
  const snap = JSON.parse(scoringApp.saved());
  const restoredScoring = makeApp(JSON.stringify(snap)).window.HamDoku.getState();
  assert.equal(restoredScoring.lives, 1, 'mistake life restores');
  assert.equal(restoredScoring.marks[legalWrong], 1, 'incorrect X restores');
  const clueCounts = new Set();
  for (let level = 1; level <= 24; level++) {
    const clearApp = makeApp(JSON.stringify({ level, soundEnabled: false }));
    const { solution, fixed } = clearApp.window.HamDoku.getState();
    clueCounts.add(fixed.length);
    const placements = solution.filter(index => !fixed.includes(index));
    const last = placements.at(-1);
    clearApp.doubleTap(Array.from({length: clearApp.window.HamDoku.getState().size ** 2}, (_, index) => index).find(index => !solution.includes(index)));
    for (const index of placements.slice(0, -1)) clearApp.doubleTap(index);
    assert.equal(clearApp.els['clear-dialog'].open, undefined, 'the dialog waits for the last hamster');
    clearApp.doubleTap(last);
    assert(clearApp.window.HamDoku.getState().completed);
    assert.equal(clearApp.window.HamDoku.getState().lives, 2);
    assert.equal(clearApp.els['status-message'].textContent, 'ステージクリア！');
    assert.equal(clearApp.els['clear-dialog'].open, true);
    assert.equal(clearApp.els.confetti.children.length, 42);
    assert.equal(clearApp.els['clear-dialog'].openCount, 1);
    // At 390×568 on level 9 the next button overlaps the final cell.
    clearApp.doubleTap(last);
    clearApp.els['next-level-button'].fire('click');
    assert.equal(clearApp.els['clear-dialog'].openCount, 1);
    assert.equal(clearApp.window.HamDoku.getState().level, level, 'rapid finishing taps cannot advance the level');
    const restoredClear = makeApp(clearApp.saved());
    assert.equal(JSON.stringify(restoredClear.window.HamDoku.getState()), JSON.stringify(clearApp.window.HamDoku.getState()));
    assert.equal(restoredClear.els['clear-dialog'].open, true);
    clearApp.finishArrival();
    clearApp.els['next-level-button'].fire('click');
    clearApp.els['next-level-button'].fire('click');
    assert.equal(clearApp.window.HamDoku.getState().level, level + 1);
    assert.equal(clearApp.window.HamDoku.getState().completed, false);
    assert.equal(clearApp.els['clear-dialog'].open, false);
    assert.equal(JSON.parse(clearApp.saved()).level, level + 1);
  }
  assert(clueCounts.has(0) && [...clueCounts].some(count => count > 0));
  const legacyApp = makeApp();
  const legacyMark = legacyApp.window.HamDoku.getState().solution[0];
  legacyApp.key(legacyMark, 'Enter');
  assert.equal(makeApp(legacyApp.saved()).window.HamDoku.getState().marks[legacyMark], 1, 'restore an X on an empty solution cell');
  const levelTwo = makeApp(JSON.stringify({ level: 2, soundEnabled: false })); levelTwo.els['restart-button'].fire('click'); levelTwo.els['confirm-accept'].fire('click'); assert.equal(levelTwo.window.HamDoku.getState().level, 2, 'stage reset preserves level'); levelTwo.els['settings-button'].fire('click'); levelTwo.els['reset-progress-button'].fire('click'); assert(levelTwo.els['confirm-dialog'].open); levelTwo.els['confirm-cancel'].fire('click'); assert.equal(levelTwo.window.HamDoku.getState().level, 2); levelTwo.els['reset-progress-button'].fire('click'); levelTwo.els['confirm-accept'].fire('click'); assert.equal(levelTwo.window.HamDoku.getState().level, 1);
  for (let level = 1; level <= 21; level++) { const s = makeApp(JSON.stringify({level})).window.HamDoku.getState(); assert(s.unique); assert.equal(new Set(s.solution.map(i => i % s.size)).size, s.size); assert.equal(new Set(s.solution.map(i => s.regions[i])).size, s.size); for (let r=1;r<s.size;r++) assert(Math.abs(s.solution[r]%s.size-s.solution[r-1]%s.size)>1); for(let c=0;c<s.size;c++){const group=s.regions.map((v,i)=>v===c?i:-1).filter(i=>i>=0),seen=new Set([group[0]]),q=[group[0]];while(q.length){const i=q.shift();for(const j of group)if(!seen.has(j)&&Math.abs(Math.floor(i/s.size)-Math.floor(j/s.size))+Math.abs(i%s.size-j%s.size)===1){seen.add(j);q.push(j)}} assert.equal(seen.size,group.length);}}
  const html = fs.readFileSync(path.join(gameDir, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(gameDir, 'styles.css'), 'utf8');
  const seed = fs.readFileSync(path.join(gameDir, 'assets/seed.png'));
  const silhouette = fs.readFileSync(path.join(gameDir, 'assets/silhouette.png'));
  assert(fs.readFileSync(path.join(gameDir, 'game.js'), 'utf8').includes('./assets/seed.png'), 'life icons use the seed asset');
  assert(seed.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && seed[25] === 6, 'seed asset is a transparent RGBA PNG');
  assert(silhouette.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && silhouette[25] === 6, 'silhouette asset is a transparent RGBA PNG');
  assert(css.includes('-webkit-mask: url("./assets/silhouette.png")') && css.includes('mask: url("./assets/silhouette.png")'), 'progress silhouette uses the image mask');
  assert(!/\.cell\.(?:marked|wrong)::before\s*\{[^}]*rotate\s*\(/s.test(css) && !css.includes('cross-one') && !css.includes('cross-two'), 'X mark styling and animations do not rotate');
  assert(css.includes('transform: none; border-radius: 0; box-shadow: none;') && css.includes('animation: mark-pop'), 'X uses a rotation-free animated mask');
  assert(css.includes('.region-dot::after { content: none; display: none; }'), 'CSS-drawn progress silhouette is removed');
  assert(css.includes('.board { display: grid; aspect-ratio: 1;') || /\.board\s*\{[^}]*aspect-ratio:\s*1/s.test(css), 'board remains square');
  assert(css.includes('100dvh') && css.includes('max-width: 459px'), 'small mobile viewport styles are present');
  assert(html.includes('href="../../"'), 'HamDoku has a relative link back to the portal');
  console.log('Passed: bidirectional swipes, tap and double tap, modal cancellation and reset, legacy storage, completion and advancement on levels 1–24, uniqueness and connected regions on levels 1–21.');
})().catch(error => { console.error(error); process.exitCode = 1; });

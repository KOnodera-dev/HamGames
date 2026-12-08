const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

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
  showModal() { this.open = true; }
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
    elementFromPoint(x, y) { const n = app.window.HamDoku.getState().size; const col = Math.floor(x / (400 / n)), row = Math.floor(y / (400 / n)); return col >= 0 && col < n && row >= 0 && row < n ? els.board.children[row * n + col] : null; }
  };
  const win = { setTimeout, clearTimeout, scrollTo() {}, matchMedia: () => ({ matches: true }) };
  const app = { els, window: win, saved: () => stored };
  vm.runInNewContext(fs.readFileSync('game.js', 'utf8'), { document: doc, window: win, localStorage: { getItem: () => stored, setItem: (_, v) => { stored = v; } }, navigator: {}, Date, Math, JSON, Set, Array, Number, String, Error });
  app.event = (type, index, x, y) => els.board.fire(type, { pointerId: 1, button: 0, target: els.board.children[index], clientX: x, clientY: y, preventDefault() {} });
  app.tap = index => { const n = win.HamDoku.getState().size; const x = (index % n + .5) * 400 / n, y = (Math.floor(index / n) + .5) * 400 / n; app.event('pointerdown', index, x, y); app.event('pointerup', index, x, y); };
  app.key = (index, key) => els.board.fire('keydown', { target: els.board.children[index], key, preventDefault() {} });
  return app;
}
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
(async () => {
  const app = makeApp(); let state = app.window.HamDoku.getState();
  assert(state.unique);
  app.key(0, 'Enter'); assert.equal(app.window.HamDoku.getState().marks[0], 1);
  app.event('pointerdown', 0, 50, 50); app.event('pointermove', 3, 350, 50); app.event('pointermove', 0, 50, 50); app.event('pointerup', 0, 50, 50);
  state = app.window.HamDoku.getState(); assert.deepEqual(Array.from(state.marks.slice(0, 4)), [1,1,1,1], 'fast swipe keeps existing mark and fills intermediate cells');
  app.tap(0); await delay(285); assert.equal(app.window.HamDoku.getState().marks[0], 0, 'single tap removes mark');
  const solution = state.solution.find(i => !state.fixed.includes(i)); app.tap(solution); app.tap(solution);
  assert.equal(app.window.HamDoku.getState().pieces[solution], 1, 'double tap places hamster'); await delay(285);
  assert.equal(app.window.HamDoku.getState().marks[solution], 0, 'double tap leaves no pending mark');
  const sx = (solution % 4 + .5) * 100, sy = (Math.floor(solution / 4) + .5) * 100;
  app.event('pointerdown', solution, sx, sy); app.event('pointermove', solution, sx + 15, sy); app.event('pointerup', solution, sx + 15, sy);
  assert.equal(app.window.HamDoku.getState().pieces[solution], 1, 'swipe preserves a placed hamster');
  const before = JSON.stringify(app.window.HamDoku.getState());
  app.els['restart-button'].fire('click'); assert(app.els['confirm-dialog'].open); app.els['confirm-cancel'].fire('click'); assert.equal(JSON.stringify(app.window.HamDoku.getState()), before, 'cancel preserves state');
  app.els['restart-button'].fire('click'); app.els['confirm-accept'].fire('click'); assert.equal(app.window.HamDoku.getState().level, 1); assert(!app.window.HamDoku.getState().marks.some(Boolean));
  app.key(1, 'Enter'); const restored = makeApp(app.saved()); assert.deepEqual(Array.from(restored.window.HamDoku.getState().marks), Array.from(app.window.HamDoku.getState().marks));
  const levelTwo = makeApp(JSON.stringify({ level: 2, soundEnabled: false })); levelTwo.els['restart-button'].fire('click'); levelTwo.els['confirm-accept'].fire('click'); assert.equal(levelTwo.window.HamDoku.getState().level, 2, 'stage reset preserves level'); levelTwo.els['settings-button'].fire('click'); levelTwo.els['reset-progress-button'].fire('click'); assert(levelTwo.els['confirm-dialog'].open); levelTwo.els['confirm-cancel'].fire('click'); assert.equal(levelTwo.window.HamDoku.getState().level, 2); levelTwo.els['reset-progress-button'].fire('click'); levelTwo.els['confirm-accept'].fire('click'); assert.equal(levelTwo.window.HamDoku.getState().level, 1);
  for (let level = 1; level <= 21; level++) { const s = makeApp(JSON.stringify({level})).window.HamDoku.getState(); assert(s.unique); assert.equal(new Set(s.solution.map(i => i % s.size)).size, s.size); assert.equal(new Set(s.solution.map(i => s.regions[i])).size, s.size); for (let r=1;r<s.size;r++) assert(Math.abs(s.solution[r]%s.size-s.solution[r-1]%s.size)>1); for(let c=0;c<s.size;c++){const group=s.regions.map((v,i)=>v===c?i:-1).filter(i=>i>=0),seen=new Set([group[0]]),q=[group[0]];while(q.length){const i=q.shift();for(const j of group)if(!seen.has(j)&&Math.abs(Math.floor(i/s.size)-Math.floor(j/s.size))+Math.abs(i%s.size-j%s.size)===1){seen.add(j);q.push(j)}} assert.equal(seen.size,group.length);}}
  console.log('Passed: swipe interpolation and preservation, tap/double tap, modal cancellation and reset, storage, levels 1–21 uniqueness and connected regions.');
})().catch(error => { console.error(error); process.exitCode = 1; });

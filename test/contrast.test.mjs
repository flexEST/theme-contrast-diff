import {test} from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compare, evaluate } from '../contrast.mjs';
const spec = (ink = '#000000', minimum) => ({
  themes:{day:{ink,paper:'#ffffff'}}, checks:[{id:'label',foreground:'ink',layers:['paper'],minimum}]
});
const only = (x) => evaluate(x)[0];
test('black on white and white on white give the range endpoints', () => {
  assert.equal(only(spec()).ratio,21);
  assert.equal(only(spec('#ffffff')).ratio,1);
});
test('alpha is against the rendered background, with no 8-bit rounding', () => {
  const v = spec('#00000080');
  const actual = only(v).ratio;
  const channel = 127 / 255;
  assert.ok(Math.abs(actual - 1.05 / (((channel + 0.055) / 1.055) ** 2.4 + 0.05)) < 1e-12);
  assert.equal(only(spec('#00000000')).ratio,1);
});
test('overlay order matters; aliases can chain inside a theme', () => {
  const v = spec();
  Object.assign(v.themes.day,{a:'#ff000080',b:'#0000ff80',alias:'$a',alias2:'$alias'});
  v.checks[0].layers.push('alias2','b');
  const first = only(v).ratio;
  v.checks[0].layers = ['paper','b','a'];
  assert.notEqual(first,only(v).ratio);
  v.checks[0].layers = ['paper','a','b'];
  assert.equal(first,only(v).ratio);
});
test('threshold uses full precision, not the displayed ratio', () => {
  const r = only(spec('#777777',4.5));
  assert.ok(r.ratio > 4.47 && r.ratio < 4.5);
  assert.equal(r.pass,false);
});
test('reject inaccurate inputs: transparent canvas, alias cycle and missing token', () => {
  const v = spec();
  v.themes.day.paper = '#ffffffaa';
  assert.throws(() => evaluate(v),/canvas must be opaque/);
  assert.throws(() => evaluate(spec('$ink')),/alias cycle/);
  assert.throws(() => evaluate(spec('$missing')),/unknown token/);
});
test('validate duplicate checks, null/non-finite thresholds and empty themes', () => {
  const v = spec();
  v.checks.push(v.checks[0]);
  assert.throws(() => evaluate(v),/unique/);
  for (const invalid of [null,NaN,0,22]) assert.throws(() => evaluate(spec('#000000',invalid)),/minimum/);
  assert.throws(() => evaluate({...spec(),themes:{}}),/at least one/);
});
test('baseline marks regressions, fixes, known and worsened failures', () => {
  const heads = (ink) => evaluate(spec(ink));
  assert.equal(compare(heads('#777777'), heads('#000000'))[0].state,'regression');
  assert.equal(compare(heads('#000000'), heads('#777777'))[0].state,'fixed');
  assert.equal(compare(heads('#777777'), heads('#777777'))[0].gate,false);
  assert.equal(compare(heads('#787878'), heads('#777777'))[0].state,'worsened-failure');
  assert.equal(compare(evaluate(spec('#777777',5)), heads('#777777'))[0].gate,true);
});
test('renaming a failing check reports a new failure and blocks removal', () => {
  const v = spec('#aaaaaa');
  const old = evaluate(v);
  v.checks[0].id = 'new.name';
  const rows = compare(evaluate(v), old);
  assert.deepEqual(rows.map(r=>r.state),['new-failure','removed']);
  assert.ok(rows.every(r=>r.gate));
});
test('CLI uses distinct statuses for pass, regression and bad input', () => {
  const cwd = fileURLToPath(new URL('../',import.meta.url));
  function run(...args) { return spawnSync(process.execPath,['contrast.mjs',...args],{cwd,encoding:'utf8'}); }
  assert.equal(run('demo/before.json').status,0);
  const bad = run('demo/after.json','--baseline','demo/before.json','--json');
  assert.equal(bad.status,1);
  const result = JSON.parse(bad.stdout);
  assert.equal(result.gated,1);
  assert.equal(result.rows.find(r=>r.gate).theme,'night');
  assert.equal(run('missing.json').status,2);
  assert.equal(run('demo/before.json','--mistake').status,2);
});

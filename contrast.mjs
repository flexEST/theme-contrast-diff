#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const obj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const keys = (v, where) => {
  if (!obj(v)) throw new Error(where + ' must be an object');
  return Object.keys(v).sort();
};
const slug = (s) => typeof s === 'string' && /^[a-zA-Z0-9_.-]+$/.test(s);
const hex = /^#([\da-f]{6}|[\da-f]{8})$/i;
function parse(s) {
  if (typeof s !== 'string' || !hex.test(s)) throw new Error('Expected #RRGGBB or #RRGGBBAA');
  return [1, 3, 5, 7].map((i) => i >= s.length ? 1 : parseInt(s.slice(i, i + 2), 16) / 255);
}
function palette(tokens, theme) {
  const labels = keys(tokens, 'Tokens for ' + theme);
  const cache = new Map();
  function resolve(name, chain = []) {
    if (cache.has(name)) return cache.get(name);
    if (!Object.hasOwn(tokens, name)) throw new Error(theme + ': unknown token ' + name);
    if (chain.includes(name)) throw new Error(theme + ': alias cycle ' + [...chain, name].join(' -> '));
    const raw = tokens[name];
    const alias = typeof raw === 'string' && raw.startsWith('$');
    const value = alias ? resolve(raw.slice(1), [...chain, name]) : parse(raw);
    cache.set(name, value);
    return value;
  }
  for (const name of labels) {
    if (!slug(name)) throw new Error(theme + ': invalid token name ' + name);
    try { resolve(name); } catch (error) { throw new Error(theme + '/' + name + ': ' + error.message); }
  }
  return (token) => {
    if (!slug(token)) throw new Error(theme + ': expected a token name');
    return resolve(token);
  };
}
function atop(fg, bg) {
  return fg.slice(0, 3).map((c, i) => c * fg[3] + bg[i] * (1 - fg[3])).concat(1);
}
function luminance(q) {
  const [r, g, b] = q.slice(0, 3).map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function evaluate(spec) {
  keys(spec, 'Input');
  const themeNames = keys(spec.themes, 'themes');
  if (!themeNames.length) throw new Error('Expected at least one theme');
  if (!Array.isArray(spec.checks) || !spec.checks.length) throw new Error('Expected a nonempty checks array');
  const used = new Set();
  const checks = spec.checks.map((c) => {
    if (!obj(c) || !slug(c.id) || used.has(c.id)) throw new Error('Expected unique check IDs');
    used.add(c.id);
    if (!Array.isArray(c.layers) || c.layers.length === 0) throw new Error(c.id + ': layers must name a canvas and optional overlays');
    const minimum = c.minimum === undefined ? 4.5 : c.minimum;
    if (!Number.isFinite(minimum) || minimum < 1 || minimum > 21) throw new Error(c.id + ': minimum must be between 1 and 21');
    return { ...c, minimum };
  }).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return themeNames.flatMap((theme) => {
    if (!slug(theme)) throw new Error('Invalid theme name: ' + theme);
    const color = palette(spec.themes[theme], theme);
    return checks.map((c) => {
      const [canvas, ...overlays] = c.layers.map(color);
      if (canvas[3] !== 1) throw new Error(theme + '/' + c.id + ': canvas must be opaque');
      const bg = overlays.reduce((below, above) => atop(above, below), canvas);
      const fg = atop(color(c.foreground), bg);
      const [l, r] = [luminance(fg), luminance(bg)];
      const ratio = (Math.max(l, r) + 0.05) / (Math.min(l, r) + 0.05);
      return {theme, id: c.id, ratio, minimum: c.minimum, pass: ratio >= c.minimum};
    });
  });
}
const id = (r) => r.theme + '/' + r.id;
export function compare(current, baseline) {
  if (!baseline) return current.map((r) => ({ ...r, state: r.pass ? 'pass' : 'fail', gate: !r.pass }));
  const old = new Map(baseline.map((r) => [id(r), r]));
  const out = current.map((r) => {
    const prev = old.get(id(r));
    old.delete(id(r));
    const delta = prev ? r.ratio - prev.ratio : null;
    const state = !prev ? (r.pass ? 'new-pass' : 'new-failure')
      : prev.pass && !r.pass ? 'regression'
      : !prev.pass && r.pass ? 'fixed'
      : !r.pass && (delta < -1e-9 || r.minimum > prev.minimum) ? 'worsened-failure'
      : !r.pass ? 'known-failure' : 'pass';
    return { ...r, previousRatio: prev?.ratio ?? null, previousMinimum: prev?.minimum ?? null, delta, state, gate: ['new-failure', 'regression', 'worsened-failure'].includes(state) };
  });
  for (const r of old.values()) out.push({theme:r.theme, id:r.id, previousRatio:r.ratio, previousMinimum:r.minimum, state:'removed', gate:true});
  return out;
}
const usage = 'Usage: node contrast.mjs CURRENT.json [--baseline PREVIOUS.json] [--json]';
function main(args) {
  if (args.length === 1 && args[0] === '--help') { console.log(usage); return 0; }
  const [file, ...options] = args;
  if (!file || file.startsWith('--')) throw new Error(usage);
  let baselineFile;
  let json = false;
  for (let i = 0; i < options.length; i++) {
    if (options[i] === '--json' && !json) json = true;
    else if (options[i] === '--baseline' && baselineFile === undefined && options[i + 1] && !options[i + 1].startsWith('--')) baselineFile = options[++i];
    else throw new Error(usage);
  }
  const load = (f) => evaluate(JSON.parse(readFileSync(f, 'utf8')));
  const rows = compare(load(file), baselineFile && load(baselineFile));
  const gated = rows.filter((r) => r.gate).length;
  if (json) console.log(JSON.stringify({gated, rows}, null, 2));
  else {
    for (const r of rows) {
      const prev = r.previousRatio == null ? '' : ' (was ' + r.previousRatio.toFixed(3) + ', min ' + r.previousMinimum + ')';
      const now = r.ratio === undefined ? '' : ' ' + r.ratio.toFixed(3) + ':1 (min ' + r.minimum + ')';
      console.log(id(r) + ' ' + r.state + now + prev);
    }
    console.log(gated + ' blocking finding(s); ' + rows.length + ' rows');
  }
  return gated ? 1 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 2; }
}

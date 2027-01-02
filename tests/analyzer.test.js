import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, buildGraph } from '../server/analyzer.js';
const before = {
  'discount.js': 'export function discount(price){return price*0.9}',
  'cart.js':
    'import {discount as applyDiscount} from "./discount.js"; export function cartTotal(p){return applyDiscount(p)}',
  'checkout.js':
    'import {cartTotal} from "./cart.js"; export function checkout(p){return cartTotal(p)}',
  'format.js': 'export function discount(x){return String(x)}',
};
test('alias resolution and reverse BFS distinguish unrelated same-name symbol', () => {
  let after = {
    ...before,
    'discount.js': 'export function discount(price,rate){return price*(1-rate)}',
  };
  let r = analyze(before, after);
  assert.equal(r.changes.length, 1);
  assert.equal(r.changes[0].signatureChanged, true);
  assert.deepEqual(
    r.impacts.map((i) => [i.qualified, i.distance]),
    [
      ['cartTotal', 1],
      ['checkout', 2],
    ]
  );
  assert.deepEqual(r.impacts[1].path, [
    'checkout.js::checkout',
    'cart.js::cartTotal',
    'discount.js::discount',
  ]);
});
test('removed files retain old dependency paths', () => {
  let after = { ...before };
  delete after['discount.js'];
  let r = analyze(before, after);
  assert.equal(r.changes[0].type, 'DELETED');
  assert.equal(r.impacts.length, 2);
  assert.ok(r.warnings.some((x) => x.expression === './discount.js'));
});
test('formatting and whitespace do not make false changes', () => {
  let after = {
    ...before,
    'discount.js': '// comment\nexport  function discount ( price ) { return price * 0.9 }',
  };
  assert.equal(analyze(before, after).changes.length, 0);
});
test('new symbols and cycles terminate', () => {
  let a = { 'a.js': 'export function a(){return b()} export function b(){return a()}' };
  let b = {
    'a.js':
      'export function a(){return b()+1} export function b(){return a()} export const c=()=>1',
  };
  let r = analyze(a, b);
  assert.equal(r.changes.length, 2);
  assert.equal(r.impacts.length, 1);
});
test('Python imported aliases resolve direct and transitive impacts', () => {
  const a = {
    'discount.py': 'def discount(price):\n    return price * .9\n',
    'cart.py': 'from discount import discount as d\ndef total(p):\n    return d(p)\n',
    'checkout.py': 'from cart import total\ndef checkout(p):\n    return total(p)\n',
    'format.py': 'def discount(p):\n    return str(p)\n',
  };
  const b = { ...a, 'discount.py': 'def discount(price, rate):\n    return price * (1-rate)\n' };
  const r = analyze(a, b);
  assert.deepEqual(
    r.impacts.map((x) => [x.qualified, x.distance]),
    [
      ['total', 1],
      ['checkout', 2],
    ]
  );
});
test('Java package import and static calls resolve conservatively', () => {
  const a = {
    'util/Discount.java':
      'package util; public class Discount { public static int apply(int p){return p;} }',
    'shop/Cart.java':
      'package shop; import util.Discount; public class Cart { int total(int p){return Discount.apply(p);} }',
    'shop/Checkout.java':
      'package shop; public class Checkout { int go(){return Cart.total(10);} }',
  };
  const b = {
    ...a,
    'util/Discount.java':
      'package util; public class Discount { public static int apply(int p,int r){return p-r;} }',
  };
  const r = analyze(a, b);
  assert.ok(r.impacts.some((x) => x.qualified === 'Cart.total'));
  assert.ok(r.impacts.some((x) => x.qualified === 'Checkout.go'));
});
test('TypeScript typed declarations and calls work', () => {
  const a = {
    'a.ts': 'export function f(x:number){return x}',
    'b.ts': 'import {f} from "./a"; export const g=()=>f(3)',
  };
  const b = { ...a, 'a.ts': 'export function f(x:number,y:number){return x+y}' };
  assert.ok(analyze(a, b).impacts.some((x) => x.name === 'g'));
});
test('C local calls are detected', () => {
  const a = { 'a.c': 'int a(int x){return x;} int b(int x){return a(x);}' };
  const b = { 'a.c': 'int a(int x){return x+1;} int b(int x){return a(x);}' };
  assert.ok(analyze(a, b).impacts.some((x) => x.name === 'b'));
});
test('C++ local functions resolve and unresolved member dispatch is disclosed', () => {
  const a = {
    'a.cpp': 'int a(int x){return x;} int b(int x){return a(x);} int c(){return thing.get();}',
  };
  const b = {
    'a.cpp': 'int a(int x){return x+1;} int b(int x){return a(x);} int c(){return thing.get();}',
  };
  const r = analyze(a, b);
  assert.ok(r.impacts.some((x) => x.name === 'b'));
  assert.ok(r.warnings.some((x) => x.expression === 'thing.get'));
});
test('module deletion estimates entry point risk with evidence and mitigation', () => {
  const a = {
    'discount.js': 'export function discount(p){return p}',
    'cart.js':
      'import {discount} from "./discount.js"; export function cart(p){return discount(p)}',
    'main.js': 'import {cart} from "./cart.js"; export function start(){return cart(3)}',
  };
  const b = { ...a };
  delete b['discount.js'];
  const r = analyze(a, b);
  assert.deepEqual(r.modules.assessments[0].entryPoints, ['main.js']);
  assert.equal(r.modules.assessments[0].label, 'Potential application-wide impact');
  assert.ok(r.modules.assessments[0].suggestions.some((s) => s.includes('startup')));
});
test('unfamiliar language has file-level impact fallback without invented symbols', () => {
  const a = { 'main.xyz': 'require("./helper.xyz")', 'helper.xyz': 'custom language source' };
  const b = { ...a, 'helper.xyz': 'updated source' };
  const r = analyze(a, b);
  assert.equal(r.changes.length, 0);
  assert.equal(r.modules.impacts[0].file, 'main.xyz');
  assert.equal(r.modules.impacts[0].certainty, 'heuristic');
});
test('function drill-down exposes parameters and local variables', () => {
  const g = buildGraph({
    'sample.js':
      'export function compute(price){const total=price*2;let count=1;return total+count}',
  });
  const s = g.symbols.find((x) => x.name === 'compute');
  assert.deepEqual(
    s.locals.map((v) => [v.name, v.kind]),
    [
      ['price', 'parameter'],
      ['total', 'local variable'],
      ['count', 'local variable'],
    ]
  );
});

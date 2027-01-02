import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareLanguages } from '../server/languages.js';
import { analyze } from '../server/analyzer.js';
const cases = [
  [
    'go',
    'a.go',
    'package main\nfunc calc(p int) int { return p }\nfunc main(){calc(1)}',
    'package main\nfunc calc(p int) int { return p+1 }\nfunc main(){calc(1)}',
    'main',
  ],
  [
    'rust',
    'a.rs',
    'fn calc(p:i32)->i32 {p}\nfn main(){calc(1);}',
    'fn calc(p:i32)->i32 {p+1}\nfn main(){calc(1);}',
    'main',
  ],
  [
    'ruby',
    'a.rb',
    'def calc(p)\n p\nend\ndef main\n calc(1)\nend',
    'def calc(p)\n p+1\nend\ndef main\n calc(1)\nend',
    'main',
  ],
  [
    'php',
    'a.php',
    '<?php function calc($p){return $p;} function main(){calc(1);}',
    '<?php function calc($p){return $p+1;} function main(){calc(1);}',
    'main',
  ],
  [
    'c_sharp',
    'a.cs',
    'class Shop { int Calc(int p){return p;} int Run(){return Calc(1);} }',
    'class Shop { int Calc(int p){return p+1;} int Run(){return Calc(1);} }',
    'Run',
  ],
];
for (const [lang, file, before, after, caller] of cases)
  test(lang + ' adapter resolves demonstrable local calls', async () => {
    const a = { [file]: before },
      b = { [file]: after };
    await prepareLanguages(b);
    const r = analyze(a, b);
    assert.ok(
      r.impacts.some((x) => x.name === caller),
      JSON.stringify(r.impacts)
    );
  });

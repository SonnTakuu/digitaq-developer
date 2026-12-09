#!/bin/bash
# Compile the actual Swift literal, then execute the generated JavaScript in Node.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d "${TMPDIR:?}/viewport-test.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
python3 - "$ROOT" "$WORK" <<'PY'
from pathlib import Path
import sys
root, work = map(Path, sys.argv[1:])
s = (root/'Packages/DigitaqShellKit/Sources/DigitaqShellKit/WebContainer.swift').read_text()
a = s.index('    public static let viewportScript = ')
b = s.index('    """#', a) + len('    """#')
(work/'literal.swift').write_text(s[a:b].replace('    public static let', 'let', 1)+'\nprint(viewportScript)\n')
PY
swift "$WORK/literal.swift" > "$WORK/viewport.js"
node - "$WORK/viewport.js" <<'JS'
const assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs');
const script = fs.readFileSync(process.argv[2], 'utf8');
// Fake DOM: a list of meta[name=viewport] tags; querySelector/querySelectorAll both read it.
function makeDoc(metas){
  let ready;
  const doc = {querySelector:()=>metas[0]||null, querySelectorAll:()=>metas.slice(), createElement:()=>({}),
    head:{appendChild:m=>{metas.push(m)}}, addEventListener:(_,fn)=>{ready=fn}};
  return {doc, fire:()=>ready()};
}
for (const initial of [null, 'width=device-width, initial-scale=1, maximum-scale=5, user-scalable=yes', ' maximum-scale =5, user-scalable = yes, width=device-width', 'width=device-width, maximum-scale=5, maximum-scale=3, user-scalable=yes']) {
  const metas = initial === null ? [] : [{content:initial}];
  const {doc, fire} = makeDoc(metas);
  const context = vm.createContext({document:doc});
  vm.runInContext(script, context); fire();
  assert.equal(metas.length,1);
  const once = metas[0].content;
  assert.equal((once.match(/maximum-scale/g)||[]).length,1);
  assert.equal((once.match(/user-scalable/g)||[]).length,1);
  assert.match(once,/maximum-scale=1, user-scalable=no$/);
  assert.ok(!once.includes('maximum-scale=5'));
  vm.runInContext(script, context); fire();
  assert.equal(metas.length,1);
  assert.equal(metas[0].content,once);
  console.log('PASS',JSON.stringify(initial),'->',once);
}
// T-310: the script runs at document start, before the page's own tag is parsed. It must not create a tag then;
// after DOMContentLoaded the page's own viewport-fit=cover tag is kept, edited in place, and stays the only tag.
{
  const own = 'width=device-width, initial-scale=1, viewport-fit=cover';
  const metas = [];
  const {doc, fire} = makeDoc(metas);
  vm.runInContext(script, vm.createContext({document:doc}));
  assert.equal(metas.length,0,'no tag created at document start');
  metas.push({content:own});              // the page's <meta name=viewport> is parsed
  fire();                                 // DOMContentLoaded
  assert.equal(metas.length,1,'only one viewport tag');
  assert.match(metas[0].content,/viewport-fit=cover/);
  assert.match(metas[0].content,/maximum-scale=1, user-scalable=no$/);
  console.log('PASS viewport-fit=cover kept, single tag ->',metas[0].content);
}
// Every viewport tag the page has gets the zoom lock (not only the first).
{
  const metas = [{content:'width=device-width, viewport-fit=cover'},{content:'width=device-width, user-scalable=yes'}];
  const {doc, fire} = makeDoc(metas);
  vm.runInContext(script, vm.createContext({document:doc})); fire();
  assert.equal(metas.length,2);
  for (const m of metas) assert.match(m.content,/maximum-scale=1, user-scalable=no$/);
  assert.match(metas[0].content,/viewport-fit=cover/);
  console.log('PASS all page viewport tags locked');
}
JS

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {analyze,exportReport,markdown} from '../src/engine.js';

const fixture = async name => ({name, text:await readFile(`test/fixtures/pytest-observations/${name}`, 'utf8')});
const quantity = 'tests/test_cart.py::test_quantity';
const subtotal = 'tests/test_cart.py::test_subtotal';
const scan = (text, baseline) => analyze([{name:'run.log',text}],{baseline});

test('explicit pytest outcomes retain named run evidence, not inferred source lines', async () => {
  const prior = analyze([await fixture('run-a.txt')]);
  assert.deepEqual(prior.testObservations,[
    {name:quantity,source:'tests/test_cart.py',failed:{file:'run-a.txt',line:2}},
    {name:subtotal,source:'tests/test_cart.py',failed:{file:'run-a.txt',line:3}},
  ]);
  assert.equal(prior.testChanges,undefined);
  assert.doesNotMatch(markdown(prior),/changed observation across runs/i);
});

test('pass/fail change has separate baseline evidence and does not add a diagnostic signature', async () => {
  const prior = analyze([await fixture('run-a.txt')]);
  for (const baseline of [prior, await exportReport(prior)]) {
    const next = analyze([await fixture('run-b.txt')],{baseline});
    const shared = await exportReport(next,baseline);
    assert.deepEqual(shared.testChanges,[{
      name:quantity,previous:'failed',current:'passed',
      previousLocation:{file:'run-a.txt',line:2},currentLocation:{file:'run-b.txt',line:2},
    }]);
    assert.equal(shared.summary.new,0);
    assert.equal(shared.summary.resolved,3);
    assert.equal(shared.summary.unchanged,2);
    assert.equal(shared.testObservations.find(o=>o.name===subtotal).failed.line,3);
    assert.match(markdown(shared),/Changed observations across runs/);
    assert.match(markdown(shared),/Reruns and investigation are needed/);
    assert.doesNotMatch(markdown(shared),/is flaky|flaky test detected/i);
  }
  const next = analyze([await fixture('run-b.txt')]);
  const compared = await exportReport(next,await exportReport(prior));
  assert.equal(compared.testChanges[0].current,'passed');
});

test('absence, mixed outcomes, old baselines and non-test prose do not imply a changed observation', () => {
  const prior = scan(`FAILED ${quantity} - assert 3 == 2\nFAILED ${subtotal} - assert 12 == 8`);
  assert.equal(scan(`FAILED ${subtotal} - assert 12 == 8`,prior).testChanges,undefined);
  assert.equal(scan(`${quantity} PASSED\n${quantity} FAILED`,prior).testChanges,undefined);
  assert.equal(scan(`${quantity} PASSED`,{schemaVersion:1,findings:prior.findings}).testChanges,undefined);
  const unknown = scan('All tests passed\nThe docs mention tests/test_cart.py::test_quantity PASSED\nFAILED tests/test_cart.py');
  assert.equal(unknown.testObservations,undefined);
  assert.equal(scan(`${quantity} PASSED`).findings.length,0);
  assert.equal(scan(`${quantity}[AssertionError] PASSED`).findings.length,0);
  const failed = scan(`${quantity} FAILED`,scan(`${quantity} PASSED`));
  assert.equal(failed.testChanges[0].previous,'passed');
  assert.equal(failed.testChanges[0].current,'failed');
  assert.equal(failed.findings.length,0);
});

test('does not merge different test identities or parameter IDs, and rejects malformed observations', () => {
  const old = scan(`${quantity}[a] FAILED`);
  assert.equal(scan(`${quantity}[b] PASSED`,old).testChanges,undefined);
  assert.equal(scan('tests/test_other.py::test_quantity[a] PASSED',old).testChanges,undefined);
  assert.equal(scan(`${quantity}[a] PASSED`,old).testChanges[0].name,`${quantity}[param]`);
  for(const testObservations of [null,[{name:quantity,source:'tests/test_cart.py',failed:{file:'old.log',line:0}}],
    [{name:quantity,source:'tests/test_cart.py'}],Array(5001).fill(old.testObservations[0])])
    assert.throws(()=>scan(`${quantity} PASSED`,{schemaVersion:1,findings:[],testObservations}),TypeError);
});

test('Portuguese wording and export privacy separate observation evidence from log excerpts', async () => {
  const prior = scan(`FAILED ${quantity} - TOKEN=private-sentinel`);
  const current = analyze([{name:'current.log',text:`${quantity} PASSED`}],{lang:'pt-BR',baseline:prior});
  const shared = await exportReport(current,prior);
  const md = markdown(shared);
  assert.match(md,/Observações alteradas entre execuções/);
  assert.match(md,/investigação/);
  assert.doesNotMatch(JSON.stringify(shared)+md,/private-sentinel/);
  assert.equal(scan(`FAILED ${quantity}[TOKEN=private] - assert 1 == 2`).testObservations,undefined);
});


test('bounds observation counts and escapes/redacts imported log labels', async () => {
  const crowded = scan(Array.from({length:5001},(_,i)=>'tests/demo.py::test_'+i+' PASSED').join('\n')+'\nENOSPC');
  assert.equal(crowded.testObservations.length,5000);
  assert.equal(crowded.testObservationsTruncated,true);
  assert.equal(crowded.findings.length,1);
  assert.equal(scan('tests/demo.py::test_0 FAILED',crowded).testChanges,undefined);
  const baseline={schemaVersion:1,findings:[],testObservations:[{
    name:quantity,source:'ignored',failed:{file:'<script> TOKEN=private-sentinel',line:1},
  }]};
  const report=await exportReport(scan(`${quantity} PASSED`,baseline),baseline);
  assert.equal(report.testChanges[0].previousLocation.file,'<script> TOKEN=[REDACTED]');
  assert.doesNotMatch(markdown(report),/<script>|private-sentinel/);
  assert.doesNotMatch(JSON.stringify(report),/private-sentinel/);
  const mixed=scan(`${quantity} FAILED\n${quantity} PASSED`);
  assert.equal(scan(`${quantity} PASSED`,mixed).testChanges,undefined);
});

test('parameter values stay private while exported IDs keep outcomes distinct', async () => {
  const param = 'customer-private-value';
  const other = 'another-private-value';
  const before = await exportReport(scan(quantity+'['+param+'] FAILED\n'+quantity+'['+other+'] FAILED'));
  const after = await exportReport(scan(quantity+'['+param+'] PASSED\n'+quantity+'['+other+'] FAILED'),before);
  assert.equal(after.testObservations.length,2);
  assert.equal(after.testChanges.length,1);
  assert.equal(after.testChanges[0].id,before.testObservations[0].id);
  assert.notEqual(before.testObservations[0].id,before.testObservations[1].id);
  assert.doesNotMatch(JSON.stringify(before)+JSON.stringify(after)+markdown(after),/customer-private-value|another-private-value/);
});

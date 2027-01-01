import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyze, signature} from '../src/engine.js';

const scan = (text, options) => analyze([{name: 'nix.log', text}], options);
const groups = report => report.errorGroups.map(g => [g.rule, g.count, g.files.map(f => f.path)]);
const evidence = report => report.findings.map(f => f.evidence);

test('Nix builder, hash mismatch and missing attribute failures are matched and grouped', () => {
  const log = [
    "error: builder for '/nix/store/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-app-0.1.0.drv' failed with exit code 1;",
    '       last 10 log lines:',
    '       > make: *** [Makefile:12: build] Error 2',
    "       For full logs, run 'nix log /nix/store/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-app-0.1.0.drv'.",
    "error: hash mismatch in fixed-output derivation '/nix/store/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb-source.drv':",
    '         specified: sha256-1111111111111111111111111111111111111111111=',
    '            got:    sha256-2222222222222222222222222222222222222222222=',
    "error: 1 dependencies of derivation '/nix/store/cccccccccccccccccccccccccccccccc-env.drv' failed to build",
    "error: attribute 'packages.x86_64-linux.default' missing",
    '       at ./flake.nix:24:7:',
  ].join('\n');

  const report = scan(log);
  assert.deepEqual(groups(report), [['nix-error', 3, ['nix.log', 'flake.nix']]]);
  assert.deepEqual(evidence(report), [
    'builder for app-0.1.0.drv failed with exit code 1',
    'hash mismatch in fixed-output derivation source.drv (specified: sha256-1111111111111111111111111111111111111111111=, got: sha256-2222222222222222222222222222222222222222222=)',
    "flake.nix:24:7 attribute 'packages.x86_64-linux.default' missing",
  ]);
});

test('GitHub Actions log prefixes and store hash changes stay compatible across baselines', () => {
  const first = "nix\tBuild\t2027-01-01T10:00:00.0000000Z ##[error]error: builder for '/nix/store/11111111111111111111111111111111-pkg.drv' failed with exit code 2;";
  const second = "error: builder for '/nix/store/99999999999999999999999999999999-pkg.drv' failed with exit code 2;";
  const baseline = scan(first);
  assert.equal(scan(second, {baseline}).summary.new, 0);

  const flake1 = ["error: attribute 'devShell' missing", 'at nix/dev.nix:10:3:'].join('\n');
  const flake2 = ["error: attribute 'devShell' missing", 'at nix/dev.nix:42:3:'].join('\n');
  assert.equal(scan(flake2, {baseline: scan(flake1)}).summary.new, 0);
});

test('Nix warnings and unrelated messages do not match nix-error', () => {
  const report = scan([
    "warning: Nix search path entry '/nix/var/nix/profiles/per-user/root/channels' does not exist",
    'evaluating derivation... done',
    "trace: attribute 'optional' missing, using default",
  ].join('\n'));
  assert.deepEqual(groups(report), []);
});

test('generic missing attributes without a Nix location are not Nix failures', () => {
  assert.ok(!scan("error: attribute 'optional' missing").findings.some(f => f.rule === 'nix-error'));
});

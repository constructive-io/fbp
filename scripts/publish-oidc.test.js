'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const {
  loadWorkspacePackages,
  validatePublishablePackages,
  findMissingWorkspaceDeps,
  topologicalSort,
  parseTagName,
  resolveDistTag,
  parseArgs,
  normalizeRepoUrl,
} = require('./publish-oidc');

test('normalizeRepoUrl normalizes git+ and .git variants', () => {
  assert.equal(
    normalizeRepoUrl('git+https://github.com/constructive-io/fbp.git'),
    'https://github.com/constructive-io/fbp'
  );
  assert.equal(
    normalizeRepoUrl('https://github.com/constructive-io/fbp/'),
    'https://github.com/constructive-io/fbp'
  );
});

test('validatePublishablePackages passes for current workspace packages', () => {
  const rootDir = path.resolve(__dirname, '..');
  const packages = loadWorkspacePackages(rootDir);
  const errors = validatePublishablePackages(packages);
  assert.deepEqual(errors, []);
  const publicNames = packages.filter((pkg) => !pkg.private).map((pkg) => pkg.name);
  assert.ok(publicNames.includes('@fbp/spec'));
  assert.ok(publicNames.includes('@fbp/types'));
  assert.ok(!publicNames.includes('@fbp/editor'));
});

test('validatePublishablePackages flags missing repository, directory, license, or private access', () => {
  const errors = validatePublishablePackages([
    {
      dir: 'foo',
      relDir: 'packages/foo',
      name: '@fbp/foo',
      version: '0.1.0',
      private: false,
      pkg: {
        name: '@fbp/foo',
        publishConfig: { access: 'restricted' },
      },
    },
    {
      dir: 'priv',
      relDir: 'packages/priv',
      name: '@fbp/priv',
      version: '0.1.0',
      private: true,
      pkg: { name: '@fbp/priv', private: true },
    },
  ]);

  assert.equal(errors.length, 4);
  assert.match(errors[0], /publishConfig\.access/);
  assert.match(errors[1], /publishConfig\.directory/);
  assert.match(errors[2], /license/);
  assert.match(errors[3], /repository/);
});

test('topologicalSort orders internal workspace dependencies before dependents', () => {
  const sorted = topologicalSort([
    {
      name: '@fbp/graph-editor',
      pkg: { dependencies: { '@fbp/evaluator': 'workspace:*' } },
    },
    {
      name: '@fbp/evaluator',
      pkg: { dependencies: { '@fbp/spec': 'workspace:*' } },
    },
    {
      name: '@fbp/spec',
      pkg: { dependencies: {} },
    },
  ]);

  assert.deepEqual(
    sorted.map((p) => p.name),
    ['@fbp/spec', '@fbp/evaluator', '@fbp/graph-editor']
  );
});

test('findMissingWorkspaceDeps detects internal deps not yet published on npm', () => {
  const spec = {
    name: '@fbp/spec',
    version: '1.5.0',
    pkg: {
      dependencies: {
        '@fbp/types': 'workspace:*',
        '@fbp/core': 'workspace:*',
      },
    },
  };
  const byName = new Map([
    [spec.name, spec],
    ['@fbp/types', { name: '@fbp/types', version: '0.1.0', pkg: {} }],
    ['@fbp/core', { name: '@fbp/core', version: '1.2.0', pkg: {} }],
  ]);
  const available = new Map([
    ['@fbp/types', new Set()],
    ['@fbp/core', new Set(['1.2.0'])],
  ]);

  assert.deepEqual(findMissingWorkspaceDeps(spec, byName, available), [
    '@fbp/types@0.1.0',
  ]);
});

test('parseTagName parses scoped lerna release tags and rejects malformed tags', () => {
  assert.deepEqual(parseTagName('@fbp/evaluator@0.1.0'), {
    name: '@fbp/evaluator',
    version: '0.1.0',
  });
  assert.deepEqual(parseTagName('@fbp/graph-editor@0.2.0-beta.1'), {
    name: '@fbp/graph-editor',
    version: '0.2.0-beta.1',
  });
  assert.throws(() => parseTagName('v1.0.0'));
  assert.throws(() => parseTagName('@fbp/evaluator@not-semver'));
});

test('resolveDistTag keeps prereleases off the latest dist-tag', () => {
  assert.equal(resolveDistTag('1.2.0', null), 'latest');
  assert.equal(resolveDistTag('0.2.0-beta.1', null), 'beta');
  assert.equal(resolveDistTag('1.0.0-rc.2', null), 'rc');
  assert.equal(resolveDistTag('0.2.0-0', null), 'next');
  assert.equal(resolveDistTag('1.2.0-latest.1', null), 'next');
  assert.equal(resolveDistTag('1.2.0-v1.0', null), 'next');
  assert.equal(resolveDistTag('0.2.0-beta.1', 'canary'), 'canary');
  assert.throws(() => resolveDistTag('0.2.0-beta.1', 'latest'), /prerelease/);
});

test('parseArgs parses package lists, flags, and dist-tag', () => {
  const parsed = parseArgs([
    '--package',
    '@fbp/evaluator, graph-editor',
    '--tag',
    'next',
    '--dry-run',
    '--skip-unregistered',
  ]);
  assert.deepEqual(parsed.packages, ['@fbp/evaluator', 'graph-editor']);
  assert.equal(parsed.tag, 'next');
  assert.equal(parsed.dryRun, true);
  assert.equal(parsed.skipUnregistered, true);
});

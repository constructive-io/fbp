import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

// Whatever is listed under `dependencies` installs into every consumer, so build-time tooling stays out of it.
it('lists as runtime dependencies only the packages the source imports', () => {
  const root = join(__dirname, '..');
  const { dependencies } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const source = readdirSync(join(root, 'src')).map(file => readFileSync(join(root, 'src', file), 'utf8')).join('\n');
  const imported = new Set([...source.matchAll(/from '((?:@[^/']+\/)?[^./'][^/']*)/g)].map(match => match[1]));
  expect(Object.keys(dependencies).sort()).toEqual([...imported].sort());
});

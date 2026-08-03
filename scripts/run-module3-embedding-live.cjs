const { spawnSync } = require('node:child_process');
const path = require('node:path');
const dotenv = require('dotenv');

const root = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(root, '.env') });
const useVoyage = Boolean(process.env.VOYAGE_API_KEY && process.env.EMBEDDING_PROVIDER === 'voyage');
const environment = { ...process.env };
if (!useVoyage) {
  environment.EMBEDDING_PROVIDER = 'deterministic';
  environment.EMBEDDING_MODEL = 'sha256-test-v1';
  environment.EMBEDDING_DIMENSION = environment.EMBEDDING_DIMENSION || '1024';
}
environment.INDEX_WORKER_ENABLED = 'false';

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, env: environment, stdio: 'inherit', shell: false });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}

run('docker', ['compose', 'up', '-d', '--build', 'postgres', 'redis', 'qdrant', 'minio', 'rag-service']);
run(process.execPath, [process.env.npm_execpath, 'run', 'db:migrate']);
run(process.execPath, [process.env.npm_execpath, 'run', 'build', '--workspace=packages/shared']);
run(process.execPath, [process.env.npm_execpath, 'run', 'build', '--workspace=apps/api']);
run(process.execPath, [path.join(root, 'apps/api/scripts/verify-module3-embedding-live.cjs')]);

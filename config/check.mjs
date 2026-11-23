import { loadRuntime } from './runtime.mjs';

try {
  loadRuntime();
  console.log('Configuration OK');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

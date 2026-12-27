import { defineConfig } from 'vite';

export default defineConfig({
  // On Windows a watched folder cannot be renamed, which breaks Unity's package import in unity-bench.
  server: { watch: { ignored: ['**/unity-bench/**', '**/external/**'] } },
});

const path = require('path')

const { i18n } = require('./next-i18next.config')

module.exports = {
  i18n,
  reactStrictMode: true,
  // Required by Next i18n with API routes, otherwise API routes 404 when fetching without trailing slash
  trailingSlash: true,
  experimental: {
    // false is also the Next.js default; it is written out so nobody "optimises" it back on.
    // With workerThreads enabled, Next runs "Collecting page data" and the build workers as
    // worker_threads and copies the parent's NODE_OPTIONS into each thread's env. The Workers
    // Builds run that failed had NODE_OPTIONS=--use-openssl-ca set, and Node
    // rejects that flag inside a Worker:
    //   Error [ERR_WORKER_INVALID_EXEC_ARGV]: Initiated Worker with invalid NODE_OPTIONS env
    //   variable: --use-openssl-ca is not allowed in NODE_OPTIONS
    // which kills the build right after "Compiled successfully". With this off, the same workers
    // are child processes (child_process.fork), where the same NODE_OPTIONS is legal.
    workerThreads: false,
  },
  // next-i18next's node client imports i18next-fs-backend at module scope even when a config
  // declares its own backend. That module reads locale files with node:fs and carries an eval
  // for .js locale files; neither can work in a worker, and the module only adds an esbuild
  // "Use of eval" warning plus dead weight to the deployed bundle. Every dictionary this app
  // serves is inlined (src/utils/i18nResources.ts), so point the import at the local no-op
  // backend instead of shipping a filesystem reader the runtime cannot use.
  webpack: config => {
    config.resolve.alias = {
      ...config.resolve.alias,
      'i18next-fs-backend': path.resolve(__dirname, 'src/utils/i18nNoopBackend.ts'),
    }
    return config
  },
}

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
}

import nextCoreWebVitals from 'eslint-config-next/core-web-vitals'
import prettier from 'eslint-config-prettier/flat'

/**
 * eslint-config-next 16 ships flat configs, so the old inline `eslintConfig.extends`
 * block in package.json no longer applies (and `next lint` was removed in Next 16).
 * `core-web-vitals` already extends the base Next config, so only it is imported.
 */
const config = [
  ...nextCoreWebVitals,
  prettier,
  {
    ignores: [
      'node_modules/**',
      '.next/**',
      '.open-next/**',
      '.wrangler/**',
      'out/**',
      'build/**',
      '.scratch/**',
      '.npm-cache-tmp/**',
      '.npm-cache/**',
      // Local verification artifacts kept at the repo root (also git-ignored):
      // scratch logs/bundled-Worker copies under .dsh-*, an isolated frozen-lockfile
      // install under .frozen-check/. Paths are explicit so application and test
      // sources are never excluded from linting.
      '.dsh-*',
      '.dsh-*/**',
      '.frozen-check/**',
      'next-env.d.ts',
    ],
  },
]

export default config

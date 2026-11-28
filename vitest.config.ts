import { defineConfig } from 'vitest/config'
import { resolve } from 'path'

export default defineConfig({
  test: {
    environment: 'node',
    // 앱 시험은 tests/ 에만 둔다. viewer/·generator/ 등 기존 도구 폴더는 보지 않는다.
    include: ['tests/**/*.test.{ts,tsx}'],
    exclude: [
      '**/node_modules/**',
      '**/.next/**',
      'viewer/**',
      'generator/**',
      'agent-kit/**',
      'eval/**',
      'runner/**',
      'out/**',
      'houses/**',
      'docs/**',
      'api/**',
      'public/viewer/**',
    ],
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, '.'),
      // server-only는 Next에 들어 있는 것을 쓴다(따로 설치하지 않는다). 시험에서는 빈 모듈로 바꾼다.
      'server-only': resolve(__dirname, 'node_modules/next/dist/compiled/server-only/empty.js'),
    },
  },
})

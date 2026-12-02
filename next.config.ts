import type { NextConfig } from "next";
import path from "node:path";

const isProduction = process.env.NODE_ENV === 'production'
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseOrigin = supabaseUrl ? new URL(supabaseUrl).origin : 'https://*.supabase.co'

// 생성기 서비스는 서버에서만 부르므로 connect-src에 넣지 않는다.
const cspHeader = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProduction ? '' : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  // 도면 겹쳐 보기의 미리보기 이미지는 Supabase Storage의 서명된 주소다(그 주소만큼만 넓힌다).
  `img-src 'self' data: blob: ${supabaseOrigin}`,
  "font-src 'self' data:",
  `connect-src 'self' ${supabaseOrigin}`,
  "worker-src 'self'",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  ...(isProduction ? ['upgrade-insecure-requests'] : []),
].join('; ')

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // next dev가 AGENTS.md를 만들지 않게 한다(같은 안내는 CLAUDE.md에 있다).
  agentRules: false,
  // localhost 외에 127.0.0.1로 열어도 개발 서버 자원을 받게 한다.
  allowedDevOrigins: ['127.0.0.1'],
  turbopack: {
    root: path.resolve(__dirname),
  },
  // 분석을 시작할 때 서버가 읽어 세션에 올리는 파일(lib/analysis/config.ts·kit.ts, 목록은 agent-kit/agent.json의 uploads).
  // 경로를 실행 중에 만들어 읽으므로 추적이 놓친다. 배포 묶음에 직접 넣는다.
  outputFileTracingIncludes: {
    '/*': ['agent-kit/*', 'agent-kit/tools/*.py', 'docs/house-format.md', 'generator/fpgen/*.py'],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Content-Security-Policy', value: cspHeader },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      // 공유 보기(로그인 없음). 같은 키는 뒤 규칙이 앞 규칙을 덮는다(headers 문서).
      //   Referrer-Policy: 토큰이 든 주소가 다른 사이트로 새지 않게.
      //   Cache-Control: 꺼진 링크가 브라우저·중간 캐시에 남아 열리지 않게.
      //   X-Robots-Tag: 검색엔진에 올리지 않는다(페이지의 robots 메타와 같은 뜻).
      {
        source: '/s/:path*',
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cache-Control', value: 'private, no-store' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
    ]
  },
};

export default nextConfig;

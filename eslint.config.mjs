import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // eslint-config-next의 기본 제외 목록을 덮어쓴다.
  globalIgnores([
    // eslint-config-next 기본 제외
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "next-env.d.ts",
    // 도구 폴더
    ".claude/**",
    ".gstack/**",
    // 이 앱 밖의 기존 도구(파이썬 생성기·뷰어·분석 도구)와 산출물
    "viewer/**",
    "generator/**",
    "agent-kit/**",
    "eval/**",
    "runner/**",
    "houses/**",
    "docs/**",
    "api/**",
    "public/viewer/**",
    // 옮겨 온 원본 사이트 소스(읽기 전용 참고)
    "reference/**",
  ]),
]);

export default eslintConfig;

import type { Metadata, Viewport } from "next";
import "./globals.css";
import { PageErrorTextProvider } from "@/components/page-error";
import { getLang, getMessages } from "@/lib/i18n";

// 설명은 화면 언어(쿠키)를 따른다.
export async function generateMetadata(): Promise<Metadata> {
  return {
    title: { default: "Floor Plan Auto", template: "%s · Floor Plan Auto" },
    description: getMessages(await getLang()).app.description,
    // 사내 도구라 검색엔진에 올리지 않는다.
    robots: { index: false, follow: false },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f8f7f3",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // 화면 언어(쿠키 fpa-lang)를 문서 언어로 알린다.
  const lang = await getLang();
  return (
    <html lang={lang}>
      <body>
        {/* 오류 화면(error.tsx, 클라이언트 컴포넌트)이 쓸 문구 */}
        <PageErrorTextProvider text={getMessages(lang).pageError}>{children}</PageErrorTextProvider>
      </body>
    </html>
  );
}

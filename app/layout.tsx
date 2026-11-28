import type { Metadata, Viewport } from "next";
import "./globals.css";
import { getLang } from "@/lib/i18n";

export const metadata: Metadata = {
  title: { default: "Floor Plan Auto", template: "%s · Floor Plan Auto" },
  description: "도면에서 집의 3D 모델과 페인트 견적 수량을 만드는 사내 도구",
  // 사내 도구라 검색엔진에 올리지 않는다.
  robots: { index: false, follow: false },
};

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
      <body>{children}</body>
    </html>
  );
}

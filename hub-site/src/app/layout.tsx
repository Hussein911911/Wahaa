import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@fontsource-variable/cairo';
import './globals.css';
import Shell from '@/components/Shell';

export const metadata: Metadata = {
  title: 'منصة واحة — Hub',
  description: 'الكونسول المركزي لكل مواقع الزبائن',
  themeColor: '#070c09',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}

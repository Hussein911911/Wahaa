import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@fontsource-variable/cairo';
import './globals.css';
import Shell from '@/components/Shell';

export const metadata: Metadata = {
  title: 'منصة واحة — Hub',
  description: 'الكونسول المركزي لكل مواقع الزبائن',
  themeColor: '#060708',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'واحة',
  },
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

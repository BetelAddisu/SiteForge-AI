import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import localFont from 'next/font/local';
import './globals.css';
import { Providers } from './providers';

const font = Inter({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800'], variable: '--font-inter' });
// Amharic (Ge'ez script) in client texts, captions and bios: Inter has no Ethiopic letters. Only
// downloaded when such letters are on the page.
const ethiopic = localFont({
  src: '../../public/fonts/noto-sans-ethiopic.woff2',
  variable: '--font-ethiopic',
  weight: '100 900',
  preload: false,
  declarations: [{ prop: 'unicode-range', value: 'U+1200-139F, U+2D80-2DDF, U+AB00-AB2F, U+1E7E0-1E7FF' }],
});

export const metadata: Metadata = {
  title: 'SiteForge AI',
  description: 'Build websites from Elementor template kits with AI: plan, mix, copy, edit and publish to WordPress.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${font.variable} ${ethiopic.variable} font-sans antialiased`}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

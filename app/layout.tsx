import type { Metadata, Viewport } from 'next';
import { JetBrains_Mono, Manrope, Orbitron } from 'next/font/google';
import { SITE } from '@/lib/site';
import { ExploreEntry } from '@/ui/explore/entry';
import { DotNav } from '@/ui/layout/dot-nav';
import { Header } from '@/ui/layout/header';
import { Ticker } from '@/ui/layout/ticker';
import { ScrollEffects } from '@/ui/space/scroll-effects';
import { ShootingStars } from '@/ui/space/shooting-stars';
import { SpaceCanvas } from '@/ui/space/space-canvas';
import './globals.css';

const display = Orbitron({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800', '900'], variable: '--font-display', display: 'swap' });
const sans = Manrope({ subsets: ['latin'], weight: ['200', '300', '400', '500'], variable: '--font-sans', display: 'swap' });
const mono = JetBrains_Mono({ subsets: ['latin'], weight: ['300', '400', '500'], variable: '--font-mono', display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: SITE.title,
  description: SITE.description,
  openGraph: { title: SITE.title, description: SITE.description, siteName: SITE.name, type: 'website', url: '/' },
  twitter: { card: 'summary_large_image', title: SITE.title, description: SITE.description },
  alternates: { canonical: '/' },
};

export const viewport: Viewport = { themeColor: '#000000', colorScheme: 'dark', width: 'device-width', initialScale: 1 };

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: SITE.name,
  url: SITE.url,
  description: SITE.description,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable}`}>
      <body>
        <noscript>
          <style>{'.reveal{opacity:1!important;transform:none!important}'}</style>
        </noscript>
        <a className="skip-link" href="#main">Skip to content</a>
        <SpaceCanvas />
        <ExploreEntry />
        <Header />
        <Ticker />
        <DotNav />
        <ShootingStars />
        <ScrollEffects />
        {children}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      </body>
    </html>
  );
}

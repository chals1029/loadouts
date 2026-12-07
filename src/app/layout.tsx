import type { Metadata, Viewport } from 'next';
import './globals.css';

const SITE_URL = 'https://codm-loadouts.vercel.app';
const SITE_TITLE = 'CODM Loadouts — Gunsmith & Meta Hub';
const SITE_DESCRIPTION =
  'Community Call of Duty: Mobile Gunsmith loadout hub. Browse MP & BR Meta tier lists, copy 5-attachment Warzone-spec codes, and share full-frame Gunsmith builds.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: SITE_TITLE,
    template: '%s | CODM Loadouts',
  },
  description: SITE_DESCRIPTION,
  alternates: {
    canonical: '/',
  },
  openGraph: {
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: '/',
    siteName: 'CODM Loadouts',
    locale: 'en_US',
    type: 'website',
    images: [
      {
        url: '/seeds/uss-9-snd.webp',
        width: 1280,
        height: 576,
        alt: 'CODM Loadouts Gunsmith and Meta Tier Hub',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: ['/seeds/uss-9-snd.webp'],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#000000',
  colorScheme: 'dark',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark bg-black">
      <body className="min-h-dvh bg-black text-white antialiased selection:bg-white/25 selection:text-white">
        {children}
      </body>
    </html>
  );
}

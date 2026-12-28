import type { Metadata, Viewport } from 'next';
import { Barlow, JetBrains_Mono, Saira_Semi_Condensed } from 'next/font/google';
import './globals.css';

const saira = Saira_Semi_Condensed({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-saira',
  display: 'swap',
});

const barlow = Barlow({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-barlow',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

const SITE_URL = 'https://codm-loadouts.vercel.app';
const SITE_TITLE = 'CODM Loadouts | Gunsmith & Meta Hub';
const SITE_DESCRIPTION =
  'Community Call of Duty: Mobile Gunsmith armory. Browse MP and BR S-Tier meta weapons, inspect full-frame Gunsmith screenshots, and share your own builds.';

// Dark is server-rendered on <html>. This only opts out before first paint when light was saved.
const THEME_INIT_SCRIPT = `(function(){var l=false;try{l=localStorage.getItem('codm-loadouts-theme-v2')==='light';}catch(e){}var r=document.documentElement;var c=l?'#F8F9FB':'#09090B';r.classList.toggle('dark',!l);r.style.colorScheme=l?'light':'dark';var u=function(){var ms=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<ms.length;i++){ms[i].setAttribute('content',c);}return ms.length>0;};if(!u()){document.addEventListener('DOMContentLoaded',u,{once:true});}})();`;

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
        url: '/og-armory-v2.png',
        width: 1200,
        height: 630,
        alt: 'CODM Loadouts Tactical Gunsmith and S-Tier Meta Hub',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: ['/og-armory-v2.png'],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  colorScheme: 'dark light',
  themeColor: '#09090B',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`dark ${saira.variable} ${barlow.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-canvas font-sans text-ink antialiased selection:bg-gold selection:text-[#09090B]">
        {children}
      </body>
    </html>
  );
}

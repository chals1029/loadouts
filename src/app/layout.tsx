import type { Metadata, Viewport } from 'next';
import { JetBrains_Mono, Plus_Jakarta_Sans, Space_Grotesk } from 'next/font/google';
import './globals.css';

const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-space-grotesk',
  display: 'swap',
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-plus-jakarta-sans',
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
  'Community Call of Duty: Mobile Gunsmith loadout hub. Browse MP & BR Meta tier lists, copy 5-attachment Warzone-spec codes, and share full-frame Gunsmith builds.';

const THEME_INIT_SCRIPT = `(function(){try{var s=localStorage.getItem('codm-loadouts-theme-v1');var d=s==='dark';var c=d?'#09090B':'#FFFFFF';document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light';var u=function(){var ms=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<ms.length;i++){ms[i].setAttribute('content',c);}return ms.length>0;};if(!u()){document.addEventListener('DOMContentLoaded',u,{once:true});}}catch(e){document.documentElement.classList.remove('dark');document.documentElement.style.colorScheme='light';}})();`;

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
  interactiveWidget: 'resizes-content',
  colorScheme: 'light dark',
  themeColor: '#FFFFFF',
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
      className={`${spaceGrotesk.variable} ${plusJakartaSans.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-[#FFFFFF] font-sans text-[#09090B] antialiased selection:bg-[#09090B] selection:text-white dark:bg-[#09090B] dark:text-[#FAFAFA] dark:selection:bg-[#FAFAFA] dark:selection:text-[#09090B]">
        {children}
      </body>
    </html>
  );
}

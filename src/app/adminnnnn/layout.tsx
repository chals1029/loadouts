import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Moderation Console',
  description: 'Private moderation, meta tier picker, and ban management console.',
  alternates: {
    canonical: null,
  },
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default function AdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}

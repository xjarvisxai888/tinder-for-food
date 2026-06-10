import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Munch Match for Restaurants',
  description: 'Swipe analytics, photo performance, and sponsored placement for your restaurant.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

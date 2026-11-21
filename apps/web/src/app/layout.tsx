import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = {
  title: 'BusinessOS · Command center',
  description: 'A central workspace for your businesses, agents, and operations.',
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

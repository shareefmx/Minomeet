// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Minomeet AI - On-Device Meeting Intelligence',
  description: 'Capture microphone & meeting audio, live transcription, and generate structured MOM minutes with AI.',
  icons: {
    icon: [
      { url: '/favicon.ico' },
      { url: '/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-16.png', sizes: '16x16', type: 'image/png' },
    ],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="light" data-theme="light">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body className="h-full w-full overflow-hidden bg-white text-[#111827] select-none font-sans">
        {children}
      </body>
    </html>
  );
}

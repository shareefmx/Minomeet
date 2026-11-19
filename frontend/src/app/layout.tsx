import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Minomeet AI - On-Device Meeting Intelligence',
  description: 'Capture microphone & meeting audio, live transcription, and generate structured MOM minutes with AI.',
  icons: {
    icon: '/favicon.ico',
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
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
      </head>
      <body className="h-screen w-screen overflow-hidden bg-white text-[#111827] select-none font-sans">
        {children}
      </body>
    </html>
  );
}

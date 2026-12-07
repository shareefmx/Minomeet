'use client';
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { ArrowLeft, ArrowUpRight } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { invoke } from '@tauri-apps/api/core';
import { toast } from 'sonner';

const cards = [
  {
    title: 'Report a Bug or Suggest a Feature',
    description: 'Found an issue or have an idea to improve Minomeet AI? Open an issue on GitHub to help us improve.',
    links: [{ label: 'Open GitHub Issues', url: 'https://github.com/shareefmx/Minomeet/issues' }],
  },
  {
    title: 'Minomeet AI Repository',
    description: 'Explore the full open-source codebase, star the repository, and check out new releases.',
    links: [{ label: 'GitHub Repository', url: 'https://github.com/shareefmx/Minomeet' }],
  },
  {
    title: 'Creator & Community',
    description: 'Follow Muhammed Shareef (@shareefmx) on GitHub and LinkedIn for project updates and AI engineering releases.',
    links: [
      { label: 'GitHub', url: 'https://github.com/shareefmx' },
      { label: 'LinkedIn', url: 'https://www.linkedin.com/in/shareefmx' },
    ],
  },
  {
    title: 'Autonomous AI Integration',
    description: 'Looking to deploy Minomeet AI or customize on-device speech intelligence across your organization?',
    links: [{ label: 'Contact Developer', url: 'https://github.com/shareefmx' }],
  },
];

async function openExternalLink(url: string) {
  try {
    await invoke('open_external_url', { url });
  } catch (error) {
    console.error('Failed to open link:', error);
    toast.error('Could not open this link. Please check your default browser.');
  }
}

export default function FeedbackPage() {
  const router = useRouter();

  return (
    <div className="h-screen overflow-y-auto bg-gray-50 dark:bg-slate-900">
      <div className="mx-auto w-full max-w-6xl px-8 py-8">
        <button
          type="button"
          onClick={() => router.back()}
          className="flex items-center gap-2 rounded text-gray-600 dark:text-gray-400 transition-colors hover:text-gray-900 dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          Back
        </button>
        <h1 className="mt-6 mb-8 text-2xl font-semibold text-gray-900 dark:text-white">Community & Feedback</h1>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-5">
          {cards.map(card => (
            <article key={card.title} className="flex min-h-40 flex-col rounded-xl border border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-800/80 p-5 pb-4 shadow-sm">
              <h2 className="text-base font-semibold leading-6 text-gray-900 dark:text-white">{card.title}</h2>
              <p className="mt-2 text-sm leading-5 text-gray-500 dark:text-gray-400">{card.description}</p>
              <div className="mt-auto pt-4 flex flex-wrap items-center gap-x-6">
                {card.links.map(link => (
                  <button
                    key={link.url}
                    type="button"
                    onClick={() => void openExternalLink(link.url)}
                    aria-label={`${link.label}`}
                    title={`${link.label}`}
                    className="inline-flex min-h-9 items-center justify-center gap-1 rounded text-xs font-semibold text-blue-600 dark:text-blue-400 transition-colors hover:text-blue-800 dark:hover:text-blue-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  >
                    {link.label}
                    <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
                  </button>
                ))}
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}

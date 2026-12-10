// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { getErrorMessage, isAbortError } from '@/utils/errors';
import React, { useState } from "react";
import { invoke } from '@tauri-apps/api/core';
import Image from 'next/image';
import { AppLogo } from "./common/AppLogo";
import AnalyticsConsentSwitch from "./AnalyticsConsentSwitch";
import { UpdateDialog } from "./UpdateDialog";
import { updateService, UpdateInfo } from '@/services/updateService';
import { useAppVersion } from '@/hooks/useAppVersion';
import { Button } from './ui/button';
import { Loader2, CheckCircle2, Sparkles, Shield, Cpu, Zap } from 'lucide-react';
import { toast } from 'sonner';

export function About() {
    const { displayVersion } = useAppVersion();
    const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
    const [isChecking, setIsChecking] = useState(false);
    const [showUpdateDialog, setShowUpdateDialog] = useState(false);

    const handleContactClick = async () => {
        try {
            await invoke('open_external_url', { url: 'https://github.com/shareefmx/Minomeet' });
        } catch (error) {
            console.error('Failed to open link:', error);
        }
    };

    const handleCheckForUpdates = async () => {
        setIsChecking(true);
        try {
            const info = await updateService.checkForUpdates(true);
            setUpdateInfo(info);
            if (info.available) {
                setShowUpdateDialog(true);
            } else {
                toast.success('You are running the latest version of Minomeet AI');
            }
        } catch (error: unknown) {
            console.error('Failed to check for updates:', error);
            toast.error('Failed to check for updates: ' + (getErrorMessage(error) || 'Unknown error'));
        } finally {
            setIsChecking(false);
        }
    };

    return (
        <div className="p-4 space-y-4 h-[80vh] overflow-y-auto">
            {/* Header */}
            <div className="text-center">
                <div className="mb-3">
                    <AppLogo
                        size="lg"
                        alt="Minomeet AI Logo"
                        className="mx-auto rounded-xl shadow-sm"
                    />
                </div>
                <h1 className="text-xl font-bold text-gray-900 dark:text-white">Minomeet AI</h1>
                <span className="text-xs text-blue-600 font-semibold bg-blue-50 dark:bg-blue-900/40 px-2 py-0.5 rounded-full">{displayVersion}</span>
                <p className="text-sm text-gray-600 dark:text-gray-300 mt-2 max-w-sm mx-auto">
                    Autonomous On-Device & Cloud Meeting Intelligence. Private audio capture and neural transcription.
                </p>
                <div className="mt-3">
                    <Button
                        onClick={handleCheckForUpdates}
                        disabled={isChecking}
                        variant="outline"
                        size="sm"
                        className="text-xs"
                    >
                        {isChecking ? (
                            <>
                                <Loader2 className="h-3 w-3 mr-2 animate-spin" />
                                Checking...
                            </>
                        ) : (
                            <>
                                <CheckCircle2 className="h-3 w-3 mr-2" />
                                Check for Updates
                            </>
                        )}
                    </Button>
                    {updateInfo?.available && (
                        <div className="mt-2 text-xs text-blue-600">
                            Update available: v{updateInfo.version}
                        </div>
                    )}
                </div>
            </div>

            {/* Core Pillars */}
            <div className="space-y-3">
                <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-200">Key Capabilities</h2>
                <div className="grid grid-cols-2 gap-2">
                    <div className="bg-gray-50 dark:bg-slate-800/60 rounded-lg p-3 hover:bg-gray-100 transition-colors">
                        <div className="flex items-center gap-1.5 mb-1">
                            <Shield className="w-3.5 h-3.5 text-blue-600" />
                            <h3 className="font-bold text-xs text-gray-900 dark:text-white">100% Privacy-First</h3>
                        </div>
                        <p className="text-[11px] text-gray-600 dark:text-gray-400 leading-relaxed">Audio streams, transcripts, and embeddings stay strictly local on your workstation.</p>
                    </div>
                    <div className="bg-gray-50 dark:bg-slate-800/60 rounded-lg p-3 hover:bg-gray-100 transition-colors">
                        <div className="flex items-center gap-1.5 mb-1">
                            <Cpu className="w-3.5 h-3.5 text-[#2563eb]" />
                            <h3 className="font-bold text-xs text-gray-900 dark:text-white">Whisper Acceleration</h3>
                        </div>
                        <p className="text-[11px] text-gray-600 dark:text-gray-400 leading-relaxed">Neural speech-to-text powered by Metal GPU, CUDA, and CPU OpenBLAS runtimes.</p>
                    </div>
                    <div className="bg-gray-50 dark:bg-slate-800/60 rounded-lg p-3 hover:bg-gray-100 transition-colors">
                        <div className="flex items-center gap-1.5 mb-1">
                            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                            <h3 className="font-bold text-xs text-gray-900 dark:text-white">Multi-Model AI</h3>
                        </div>
                        <p className="text-[11px] text-gray-600 dark:text-gray-400 leading-relaxed">Connect Ollama local models, OpenAI, Claude, Gemini, Groq, or OpenRouter.</p>
                    </div>
                    <div className="bg-gray-50 dark:bg-slate-800/60 rounded-lg p-3 hover:bg-gray-100 transition-colors">
                        <div className="flex items-center gap-1.5 mb-1">
                            <Zap className="w-3.5 h-3.5 text-emerald-600" />
                            <h3 className="font-bold text-xs text-gray-900 dark:text-white">System & Mic Audio</h3>
                        </div>
                        <p className="text-[11px] text-gray-600 dark:text-gray-400 leading-relaxed">Seamless hardware-level loopback captures Zoom, Google Meet, and microphone.</p>
                    </div>
                </div>
            </div>

            {/* Project Links & Support */}
            <div className="text-center space-y-2 pt-2">
                <button
                    onClick={handleContactClick}
                    className="inline-flex items-center px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg transition-colors shadow-sm"
                >
                    Visit Minomeet GitHub Repository
                </button>
            </div>

            {/* Attribution & Legal Notice */}
            <div className="pt-3 border-t border-gray-200 dark:border-slate-800 text-center space-y-1">
                <p className="text-xs text-gray-700 dark:text-gray-300 font-medium">
                    Developed by Muhammed Shareef (<a href="https://github.com/shareefmx" className="text-blue-600 hover:underline">@shareefmx</a>)
                </p>
                <p className="text-[10px] text-gray-400 dark:text-gray-500">
                    Minomeet AI Desktop Intelligence • Distributed under the MIT License
                </p>
            </div>
            <AnalyticsConsentSwitch />

            {/* Update Dialog */}
            <UpdateDialog
                open={showUpdateDialog}
                onOpenChange={setShowUpdateDialog}
                updateInfo={updateInfo}
            />
        </div>
    );
}

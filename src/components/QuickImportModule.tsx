import React, { useMemo, useState } from 'react';
import { Bookmark, Check, Folder, Loader2, ShieldCheck, X, Zap } from 'lucide-react';
import { QuickLink } from '../types';
import { fetchChromeBookmarks, formatToQuickLinks } from '../services/importService';

interface Props {
    onImport: (links: QuickLink[]) => void;
    onClose: () => void;
}

type Step = 'initial' | 'loading' | 'selection' | 'success' | 'error';

export default function QuickImportModule({ onImport, onClose }: Props) {
    const [step, setStep] = useState<Step>('initial');
    const [bookmarks, setBookmarks] = useState<QuickLink[]>([]);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [errorMessage, setErrorMessage] = useState('');

    const bookmarkGroups = useMemo(() => {
        const groups = new Map<string, QuickLink[]>();

        bookmarks.forEach((bookmark) => {
            const category = bookmark.category || 'Imported Bookmarks';
            const existing = groups.get(category);
            if (existing) existing.push(bookmark);
            else groups.set(category, [bookmark]);
        });

        return Array.from(groups.entries());
    }, [bookmarks]);

    const handleBookmarkImport = async () => {
        setStep('loading');

        try {
            await new Promise((resolve) => setTimeout(resolve, 900));
            const raw = await fetchChromeBookmarks();

            if (raw.length === 0) {
                setErrorMessage('No bookmarks were found in your browser.');
                setStep('error');
                return;
            }

            const links = formatToQuickLinks(raw);
            setBookmarks(links);
            setSelectedIds(new Set(links.map((link) => link.id)));
            setStep('selection');
        } catch (err) {
            setErrorMessage(err instanceof Error
                ? err.message
                : 'Failed to access browser bookmarks.');
            setStep('error');
        }
    };

    const handleConfirm = () => {
        const filtered = bookmarks.filter((bookmark) => selectedIds.has(bookmark.id));
        onImport(filtered);
        setStep('success');
        setTimeout(onClose, 2000);
    };

    const toggleSelect = (id: string) => {
        const next = new Set(selectedIds);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        setSelectedIds(next);
    };

    const toggleGroup = (groupLinks: QuickLink[]) => {
        const next = new Set(selectedIds);
        const allSelected = groupLinks.every((link) => next.has(link.id));

        groupLinks.forEach((link) => {
            if (allSelected) next.delete(link.id);
            else next.add(link.id);
        });

        setSelectedIds(next);
    };

    return (
        <div className="w-full mb-8 animate-reveal">
            <div className="relative overflow-hidden bg-white/50 dark:bg-white/5 backdrop-blur-xl rounded-3xl border border-gray-100 dark:border-white/10 shadow-sm p-8 md:p-10">
                <button
                    onClick={onClose}
                    className="absolute top-6 right-6 p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/5 text-gray-400 transition-colors z-20"
                    title="Dismiss"
                >
                    <X className="w-5 h-5" />
                </button>

                {step === 'initial' && (
                    <div className="relative z-10 flex flex-col md:flex-row items-center gap-8 md:gap-12">
                        <div className="flex-1 text-center md:text-left space-y-4">
                            <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-indigo-500/10 text-indigo-500">
                                <Zap className="w-6 h-6" />
                            </div>
                            <div>
                                <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
                                    Bring your bookmarks in.
                                </h2>
                                <p className="mt-2 text-sm text-gray-500 dark:text-gray-400 leading-relaxed max-w-md">
                                    StartlyTab can import your browser bookmarks and turn them into Gateways in one step.
                                </p>
                            </div>
                            <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-gray-400 justify-center md:justify-start">
                                <ShieldCheck className="w-4 h-4 text-green-500" />
                                User-triggered. Processed locally.
                            </div>
                        </div>

                        <div className="w-full md:w-auto shrink-0">
                            <button
                                onClick={handleBookmarkImport}
                                className="w-full md:w-auto min-w-[220px] inline-flex items-center justify-center gap-3 px-6 py-4 rounded-2xl bg-white dark:bg-white/10 border border-gray-200 dark:border-white/10 text-gray-900 dark:text-white hover:shadow-lg hover:-translate-y-0.5 transition-all"
                            >
                                <Bookmark className="w-5 h-5" />
                                <span className="text-sm font-semibold">Import Bookmarks</span>
                            </button>
                        </div>
                    </div>
                )}

                {step === 'loading' && (
                    <div className="flex flex-col items-center justify-center py-20 animate-in fade-in zoom-in duration-500">
                        <div className="relative">
                            <Loader2 className="w-12 h-12 text-indigo-500 animate-spin" />
                            <div className="absolute inset-0 bg-indigo-500/20 blur-xl animate-pulse" />
                        </div>
                        <p className="mt-8 text-lg font-medium text-gray-600 dark:text-gray-300 animate-pulse">
                            Gathering your bookmarks...
                        </p>
                        <p className="mt-2 text-xs text-gray-400 uppercase tracking-widest font-bold">
                            Local & Secure Processing
                        </p>
                    </div>
                )}

                {step === 'selection' && (
                    <div className="relative z-10 animate-reveal">
                        <div className="flex items-center justify-between mb-8">
                            <div>
                                <h3 className="text-2xl font-bold text-gray-900 dark:text-white serif">Choose what to keep close</h3>
                                <p className="text-sm text-gray-500 dark:text-gray-400">
                                    All bookmark folders become Gateway groups automatically.
                                </p>
                            </div>
                            <div className="text-xs font-bold text-gray-400 uppercase tracking-widest">
                                {selectedIds.size} / {bookmarks.length} Selected · {bookmarkGroups.length} Groups
                            </div>
                        </div>

                        <div className="max-h-[480px] space-y-5 overflow-y-auto pr-2 custom-scrollbar">
                            {bookmarkGroups.map(([category, groupLinks]) => {
                                const groupSelectedCount = groupLinks.filter((link) => selectedIds.has(link.id)).length;
                                const isEntireGroupSelected = groupSelectedCount === groupLinks.length;

                                return (
                                    <section key={category} className="space-y-3">
                                        <button
                                            type="button"
                                            onClick={() => toggleGroup(groupLinks)}
                                            className="sticky top-0 z-10 flex w-full items-center justify-between rounded-xl border border-gray-100 bg-white/95 px-3 py-2 text-left shadow-sm backdrop-blur dark:border-white/10 dark:bg-[#181818]/95"
                                        >
                                            <span className="flex min-w-0 items-center gap-2">
                                                <Folder className="h-4 w-4 shrink-0 text-indigo-500" />
                                                <span className="truncate text-xs font-bold text-gray-800 dark:text-gray-100">{category}</span>
                                            </span>
                                            <span className={`ml-3 rounded-full px-2.5 py-1 text-[10px] font-bold ${isEntireGroupSelected
                                                ? 'bg-indigo-500 text-white'
                                                : 'bg-gray-100 text-gray-500 dark:bg-white/10 dark:text-gray-300'}`}>
                                                {groupSelectedCount}/{groupLinks.length}
                                            </span>
                                        </button>

                                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                            {groupLinks.map((bookmark) => (
                                                <div
                                                    key={bookmark.id}
                                                    onClick={() => toggleSelect(bookmark.id)}
                                                    className={`
                                                        group relative p-3 rounded-2xl flex items-center gap-3 cursor-pointer transition-all duration-300
                                                        ${selectedIds.has(bookmark.id)
                                                            ? 'bg-indigo-500/10 border-indigo-500/50 scale-[0.98]'
                                                            : 'bg-white/50 dark:bg-white/5 border-transparent hover:bg-white/80 dark:hover:bg-white/10'}
                                                        border
                                                    `}
                                                >
                                                    <div
                                                        className={`
                                                            w-8 h-8 rounded-lg flex items-center justify-center shrink-0
                                                            ${selectedIds.has(bookmark.id) ? 'bg-indigo-500 text-white' : 'bg-gray-100 dark:bg-white/10 text-gray-400'}
                                                        `}
                                                    >
                                                        {selectedIds.has(bookmark.id) ? <Check className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
                                                    </div>
                                                    <div className="min-w-0">
                                                        <div className="text-sm font-bold text-gray-900 dark:text-gray-100 truncate">{bookmark.title}</div>
                                                        <div className="text-[10px] text-gray-500 truncate">
                                                            {(() => {
                                                                try {
                                                                    return new URL(bookmark.url).hostname;
                                                                } catch {
                                                                    return bookmark.url;
                                                                }
                                                            })()}
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </section>
                                );
                            })}
                        </div>

                        <div className="mt-8 flex justify-end gap-3">
                            <button
                                onClick={() => setStep('initial')}
                                className="px-6 py-3 rounded-full text-xs font-bold uppercase tracking-widest text-gray-500 hover:bg-gray-100 dark:hover:bg-white/5 transition-colors"
                            >
                                Back
                            </button>
                            <button
                                onClick={handleConfirm}
                                disabled={selectedIds.size === 0}
                                className="px-8 py-3 bg-black dark:bg-white text-white dark:text-black rounded-full text-xs font-bold uppercase tracking-widest hover:scale-105 transition-all shadow-xl disabled:opacity-50 disabled:scale-100"
                            >
                                Import Selected
                            </button>
                        </div>
                    </div>
                )}

                {step === 'success' && (
                    <div className="flex flex-col items-center justify-center py-20 animate-in zoom-in-95 duration-500 text-center">
                        <div className="w-20 h-20 rounded-full bg-green-500/20 text-green-500 flex items-center justify-center mb-6">
                            <Check className="w-10 h-10" />
                        </div>
                        <h2 className="text-2xl font-bold text-gray-900 dark:text-white serif">Import successful</h2>
                        <p className="mt-2 text-gray-500 dark:text-gray-400">Your bookmarks are ready and waiting for you.</p>
                    </div>
                )}

                {step === 'error' && (
                    <div className="flex flex-col items-center justify-center py-16 text-center animate-reveal">
                        <div className="w-14 h-14 rounded-full bg-red-500/10 text-red-500 flex items-center justify-center mb-5">
                            <X className="w-6 h-6" />
                        </div>
                        <h2 className="text-xl font-bold text-gray-900 dark:text-white">Import unavailable</h2>
                        <p className="mt-3 max-w-md text-sm text-gray-500 dark:text-gray-400 leading-7">{errorMessage}</p>
                        <button
                            onClick={() => setStep('initial')}
                            className="mt-6 px-6 py-3 rounded-full text-xs font-bold uppercase tracking-widest text-gray-600 bg-gray-100 hover:bg-gray-200 dark:bg-white/10 dark:text-white dark:hover:bg-white/15 transition-colors"
                        >
                            Try Again
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { QuickLink, AppState, User } from '../types';
import { syncToCloud, fetchFromCloud } from '../services/supabaseService';
import { APP_VERSION, DEFAULT_REQUESTS } from '../constants';
import { REGIONAL_DEFAULT_LINKS } from '../services/environmentService';
import { normalizeUrl, canonicalizeUrl } from '../services/urlCanonicalService';

// Helper to read app state from localStorage
const getAppState = (): AppState | null => {
    try {
        const saved = localStorage.getItem('focus_tab_state');
        return saved ? JSON.parse(saved) : null;
    } catch (e) {
        console.error('Failed to read app state', e);
        return null;
    }
};

const SidePanel: React.FC = () => {
    const activeTabId = useRef<number | undefined>(undefined);
    const [errorMessage, setErrorMessage] = useState('');

    // 2. Form State
    const [url, setUrl] = useState('');
    const [title, setTitle] = useState('');
    const [iconUrl, setIconUrl] = useState<string | null>(null);
    const [selectedCategory, setSelectedCategory] = useState<string>('Quick Access');
    const [customCategory, setCustomCategory] = useState<string>('');

    // UI states
    const [categories, setCategories] = useState<string[]>(['Quick Access']);
    const [isSaving, setIsSaving] = useState(false);
    const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
    const [shortcut, setShortcut] = useState<string>('');

    // Authentication state
    const readUser = (): User | null => {
        try { return JSON.parse(localStorage.getItem('focus_tab_user') || 'null'); }
        catch { return null; }
    };

    const refreshShortcut = useCallback(() => {
        if (typeof chrome !== 'undefined' && chrome.commands) {
            chrome.commands.getAll((commands) => {
                const actionCommand = commands.find(c => c.name === '_execute_side_panel' || c.name === '_execute_action');
                if (actionCommand && actionCommand.shortcut) {
                    setShortcut(actionCommand.shortcut);
                } else {
                    setShortcut('Not assigned');
                }
            });
        } else {
            setShortcut('Not assigned');
        }
    }, []);

    const refreshCategories = useCallback(() => {
        const appState = getAppState();
        if (appState && appState.links) {
            const existingCats = Array.from(new Set(
                appState.links
                    .filter(l => !l.id.startsWith('ghost-'))
                    .map(l => l.category)
                    .filter(c => c && c !== 'Shortcuts' && c !== '快捷指令')
            )) as string[];
            
            // Unify default categories
            const defaultCats = ['Quick Access'];
            const merged = Array.from(new Set([...defaultCats, ...existingCats]));
            setCategories(merged);

            // If "Shortcuts" exists in app state, and user is currently on "快捷指令", maybe switch?
            // For now, just ensure both are in the dropdown.
        }
    }, []);

    useEffect(() => {
        if (typeof chrome === 'undefined' || !chrome.tabs) return;
        let disposed = false;
        let revision = 0;
        let lastTabSignature = '';
        const updateActiveTab = () => {
            const requestRevision = ++revision;
            chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
                if (disposed || requestRevision !== revision) return;
                const tab = tabs[0];
                const signature = JSON.stringify([tab?.id, tab?.url, tab?.title, tab?.favIconUrl]);
                if (signature === lastTabSignature) return;
                lastTabSignature = signature;
                activeTabId.current = tab?.id;
                const supported = tab?.url && /^https?:\/\//i.test(tab.url);
                setUrl(supported ? tab.url! : '');
                setTitle(supported ? tab.title || '' : '');
                setIconUrl(supported ? tab.favIconUrl || null : null);
                setStatus('idle');
                setErrorMessage('');
            });
        };
        const onUpdated = (id: number, changes: { url?: string; title?: string; favIconUrl?: string; status?: string }) => {
            if (id === activeTabId.current && (changes.url || changes.title || changes.favIconUrl || changes.status === 'complete')) {
                updateActiveTab();
            }
        };
        const onFocus = () => { refreshShortcut(); refreshCategories(); updateActiveTab(); };
        const onStorage = (event: StorageEvent) => {
            if (event.key === 'focus_tab_state') refreshCategories();
        };
        updateActiveTab();
        refreshShortcut();
        refreshCategories();
        chrome.tabs.onActivated.addListener(updateActiveTab);
        chrome.tabs.onUpdated.addListener(onUpdated);
        window.addEventListener('focus', onFocus);
        window.addEventListener('storage', onStorage);
        return () => {
            disposed = true;
            chrome.tabs.onActivated.removeListener(updateActiveTab);
            chrome.tabs.onUpdated.removeListener(onUpdated);
            window.removeEventListener('focus', onFocus);
            window.removeEventListener('storage', onStorage);
        };
    }, [refreshShortcut, refreshCategories]);

    const handleSave = async () => {
        setIsSaving(true);
        setStatus('idle');
        setErrorMessage('');

        try {
            const normalizedUrl = normalizeUrl(url);
            const parsedUrl = new URL(normalizedUrl);
            if (!/^https?:$/.test(parsedUrl.protocol) || !parsedUrl.hostname) {
                throw new Error('Enter a valid HTTP or HTTPS website URL.');
            }
            const canonicalUrl = canonicalizeUrl(normalizedUrl);
            // Read at save time so another new tab's changes are not overwritten.
            const user = readUser();
            let appState = getAppState();
            let canSync = false;
            if (user) {
                const cloud = await fetchFromCloud(user.id, user.email);
                if (cloud.status === 'error') throw new Error('Could not load your cloud data. Please retry before saving.');
                if (readUser()?.id !== user.id) throw new Error('Your account changed. Please retry.');
                // Prefer the latest local state; hydrate from cloud on first panel-only use.
                appState = getAppState() || (cloud.status === 'success' ? cloud.data as AppState : null);
                canSync = true;
            }
            appState = appState || {
                version: APP_VERSION, links: REGIONAL_DEFAULT_LINKS.GLOBAL,
                requests: DEFAULT_REQUESTS, pinnedSnippetId: null,
                language: 'English', theme: 'light', user: null
            };
            if ((appState.links || []).some(link => {
                if (link.type === 'group-placeholder') return false;
                try { return canonicalizeUrl(link.url) === canonicalUrl; } catch { return false; }
            })) throw new Error('This website is already saved.');

            const categoryToUse = customCategory.trim() || selectedCategory || 'Quick Access';

            const newLink: QuickLink = {
                id: crypto.randomUUID(),
                url: normalizedUrl,
                canonicalUrl,
                title: title.trim(),
                icon: iconUrl,
                color: '#E5E7EB',
                category: categoryToUse,
                type: 'link'
            };

            const updatedLinks = [...(appState.links || []), newLink];
            const updatedState = { ...appState, links: updatedLinks, user: user };
            localStorage.setItem('focus_tab_state', JSON.stringify({ ...updatedState, user: null }));

            if (user && canSync) {
                try {
                    await syncToCloud(updatedState);
                } catch (cloudError) {
                    console.error('[SidePanel] Cloud sync failed:', cloudError);
                    setErrorMessage('Saved on this device. Cloud sync failed. Your local copy is kept.');
                }
            }

            setStatus('success');
            refreshCategories();
        } catch (error) {
            console.error('Failed to save link', error);
            setStatus('error');
            setErrorMessage(error instanceof Error ? error.message : 'Could not save this website.');
        } finally {
            setIsSaving(false);
        }
    };

    const handleIconUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            const reader = new FileReader();
            reader.onloadend = () => setIconUrl(reader.result as string);
            reader.readAsDataURL(file);
        }
    };

    return (
        <div className="flex flex-col h-screen bg-white dark:bg-[#0F0F0F] text-gray-900 dark:text-gray-100 font-sans">
            <div className="flex-1 px-8 py-10 overflow-y-auto space-y-8 no-scrollbar">
                {/* Header */}
                <div>
                    <h1 className="serif text-[32px] font-medium leading-tight text-gray-900 dark:text-gray-100 italic">Add Gateway</h1>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">Customize details. Leave empty to use default.</p>
                </div>

                {/* URL Field */}
                <div>
                    <label className="text-[10px] font-extrabold text-black dark:text-white uppercase tracking-[0.2em] mb-3 block">URL</label>
                    <input
                        type="text"
                        value={url}
                        onChange={(e) => { setUrl(e.target.value); setStatus('idle'); }}
                        className="w-full bg-gray-50 dark:bg-white/5 border border-black/5 dark:border-white/5 rounded-2xl px-5 py-4 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-gray-800 dark:text-gray-100 placeholder-gray-400 transition-all font-medium"
                        placeholder="https://..."
                    />
                </div>

                {/* Group Selection Chips */}
                <div className="space-y-4">
                    <label className="text-[10px] font-extrabold text-black dark:text-white uppercase tracking-[0.2em]">Group</label>
                    <div className="flex flex-wrap gap-2">
                        {categories.map((cat) => (
                            <button
                                key={cat}
                                onClick={() => {
                                    setSelectedCategory(cat);
                                    setCustomCategory('');
                                }}
                                className={`px-4 py-2 rounded-full text-[11px] font-bold uppercase tracking-widest transition-all ${(selectedCategory === cat && !customCategory)
                                        ? 'bg-black dark:bg-white text-white dark:text-black shadow-lg shadow-black/10'
                                        : 'bg-gray-100 dark:bg-white/5 text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-white/10'
                                    }`}
                            >
                                {cat}
                            </button>
                        ))}
                    </div>
                    {/* Custom Group Input */}
                    <input
                        type="text"
                        value={customCategory}
                        onChange={(e) => setCustomCategory(e.target.value)}
                        placeholder="Create or enter new group name..."
                        className="w-full bg-gray-50 dark:bg-white/5 border border-black/5 dark:border-white/5 rounded-2xl px-5 py-4 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-gray-800 dark:text-gray-100 placeholder-gray-400 transition-all font-medium"
                    />
                </div>

                {/* Custom Name & Icon Row */}
                <div className="flex items-end gap-5">
                    <div className="w-16 h-16 shrink-0 rounded-[24px] bg-gray-100 dark:bg-white/5 border border-black/5 dark:border-white/10 flex items-center justify-center overflow-hidden">
                        {iconUrl ? (
                            <img src={iconUrl} alt="Icon" className="w-10 h-10 object-contain opacity-90" />
                        ) : (
                            <div className="w-4 h-4 rounded-full bg-gray-300 dark:bg-gray-600" />
                        )}
                    </div>

                    <div className="flex-1">
                        <label className="text-[10px] font-extrabold text-black dark:text-white uppercase tracking-[0.2em] mb-3 block">Custom Name</label>
                        <input
                            type="text"
                            value={title}
                            onChange={(e) => { setTitle(e.target.value); setStatus('idle'); }}
                            placeholder="Site Title"
                            className="w-full bg-gray-50 dark:bg-white/5 border border-black/5 dark:border-white/5 rounded-2xl px-5 py-4 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-gray-800 dark:text-gray-100 font-medium"
                        />
                    </div>
                </div>

                {/* Upload Logo */}
                <div>
                    <label className="text-[10px] font-extrabold text-black dark:text-white uppercase tracking-[0.2em] mb-3 block">Upload logo</label>
                    <div className="flex items-center gap-4">
                        <label className="flex-1 bg-gray-50 dark:bg-white/5 border border-black/5 dark:border-white/5 rounded-2xl px-5 py-4 cursor-pointer hover:bg-gray-100 dark:hover:bg-white/10 transition-all group">
                            <input
                                type="file"
                                accept="image/*"
                                onChange={handleIconUpload}
                                className="hidden"
                            />
                            <span className="text-xs text-gray-400 group-hover:text-gray-600 dark:group-hover:text-gray-300 transition-colors">
                                {iconUrl ? 'Click to change image' : 'Choose local image...'}
                            </span>
                        </label>
                    </div>
                    <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-4 leading-relaxed">
                        We'll store the uploaded image locally for fast display and back it up to Supabase.
                    </p>
                </div>
            </div>

            {errorMessage && <p role="status" className="px-8 text-sm text-amber-700 dark:text-amber-400">{errorMessage}</p>}
            {/* Bottom Actions */}
            <div className="px-8 py-8 space-y-6 border-t border-gray-100 dark:border-white/5 bg-white/50 dark:bg-black/20 backdrop-blur-xl">
                <div className="flex gap-4">
                    <button
                        onClick={() => window.close()}
                        className="flex-1 py-4 rounded-full text-[11px] font-bold uppercase tracking-[0.2em] bg-gray-100 dark:bg-white/5 text-gray-700 dark:text-gray-200 hover:opacity-80 transition-all border border-transparent"
                    >
                        Cancel
                    </button>
                    <button
                        onClick={handleSave}
                        disabled={isSaving || !title.trim() || !url.trim() || status === 'success'}
                        className={`flex-1 py-4 rounded-full text-[11px] font-bold uppercase tracking-[0.2em] transition-all ${status === 'success'
                                ? 'bg-green-500 text-white'
                                : 'bg-black dark:bg-white text-white dark:text-black hover:opacity-90 active:scale-[0.98] shadow-xl shadow-black/20 dark:shadow-white/5'
                            }`}
                    >
                        {status === 'success' ? 'Saved' : isSaving ? 'Saving...' : 'Save Changes'}
                    </button>
                </div>

                {/* Hotkey Link at the bottom */}
                <button 
                    onClick={() => {
                        if (typeof chrome !== 'undefined' && chrome.tabs) {
                            chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
                        }
                    }}
                    className="w-full flex items-center justify-between px-5 py-4 bg-gray-50 dark:bg-white/5 rounded-2xl border border-black/5 dark:border-white/5 hover:bg-gray-100 dark:hover:bg-white/10 transition-all group"
                >
                    <div className="flex items-center gap-3">
                        <div className="p-2 bg-white dark:bg-white/5 rounded-lg shadow-sm border border-black/5 dark:border-white/10 group-hover:scale-110 transition-transform">
                            <svg className="w-3.5 h-3.5 text-gray-400 dark:text-gray-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                                <path d="M7 11V7a5 5 0 0110 0v4" />
                            </svg>
                        </div>
                        <span className="text-[10px] font-extrabold text-gray-400 dark:text-gray-500 uppercase tracking-widest">Global Shortcut</span>
                    </div>
                    <div className="flex items-center gap-2">
                        <span className="text-[11px] font-black text-gray-800 dark:text-gray-200">{shortcut}</span>
                        <svg className="w-3 h-3 text-gray-300 dark:text-gray-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M9 18l6-6-6-6" />
                        </svg>
                    </div>
                </button>
            </div>
        </div>
    );
};

export default SidePanel;

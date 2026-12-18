// Background script for FocusTab Extension

// Listen for auth messages from the popup/UI
// Note: We no longer use offscreen documents to avoid remote hosted code flagging.
// Social logins are handled via redirect to web + AUTH_SYNC back to extension.

// Listen for external messages (Web-to-Extension Sync)
chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
    const allowedOrigins = new Set([
        'https://startlytab.com',
        'https://www.startlytab.com'
    ]);

    if (message.type === 'AUTH_SYNC' && message.user) {
        if (!sender.origin || !allowedOrigins.has(sender.origin)) {
            console.warn('[Background] Rejected AUTH_SYNC from:', sender.origin || 'unknown origin');
            sendResponse({ success: false, error: 'unauthorized_origin' });
            return false;
        }

        console.log('[Background] Received AUTH_SYNC from:', sender.origin);
        (async () => {
            try {
                // Store auth info in chrome.storage which all extension pages can access
                await chrome.storage.local.set({ 
                    'focus_tab_user': message.user,
                    'focus_tab_token': message.token || null,
                    'focus_tab_sync_ts': Date.now()
                });
                
                // Notify every open extension page immediately. tabs.sendMessage targets
                // content scripts, while the new-tab UI is itself an extension page.
                try {
                    await chrome.runtime.sendMessage({
                        type: 'AUTH_SYNC_COMPLETE',
                        user: message.user,
                        token: message.token || null
                    });
                } catch {
                    // It is valid to have no open receiver. chrome.storage remains the
                    // durable source and will restore the session on the next new tab.
                }

                const sourceTabId = sender.tab?.id;
                // Keep the successful login in the same tab. This avoids briefly
                // rendering the website app and then closing the tab, which looked
                // like a crash even though authentication had succeeded.
                if (typeof sourceTabId === 'number') {
                    await chrome.tabs.update(sourceTabId, {
                        url: chrome.runtime.getURL('index.html'),
                        active: true
                    });
                    sendResponse({ success: true, redirected: true });
                } else {
                    sendResponse({ success: true, redirected: false });
                }
            } catch (err: any) {
                console.error('[Background] Failed to sync auth from web:', err);
                sendResponse({ error: 'sync_failed' });
            }
        })();
        return true;
    }
    return false;
});
console.log('[Background] Auth sync worker initialized.');

// Context-aware mode stores only aggregate activation timestamps. It never
// stores tab ids, titles, URLs, or browsing history.
const CONTEXT_SENSING_ENABLED_KEY = 'startly_context_sensing_enabled';
const TAB_ACTIVATIONS_KEY = 'startlytab_tab_activations_10m';
const TEN_MINUTES_MS = 10 * 60 * 1000;

async function recordAggregateTabActivation() {
    const enabledState = await chrome.storage.local.get(CONTEXT_SENSING_ENABLED_KEY);
    if (enabledState[CONTEXT_SENSING_ENABLED_KEY] !== true) return;

    const now = Date.now();
    const stored = await chrome.storage.local.get(TAB_ACTIVATIONS_KEY);
    const previous = Array.isArray(stored[TAB_ACTIVATIONS_KEY])
        ? stored[TAB_ACTIVATIONS_KEY].filter((timestamp: unknown) => (
            typeof timestamp === 'number' && now - timestamp <= TEN_MINUTES_MS
        ))
        : [];
    await chrome.storage.local.set({ [TAB_ACTIVATIONS_KEY]: [...previous, now].slice(-100) });
}

chrome.tabs.onActivated.addListener(() => {
    recordAggregateTabActivation().catch(() => {});
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'GET_CONTEXT_SUMMARY') return false;

    (async () => {
        const enabledState = await chrome.storage.local.get(CONTEXT_SENSING_ENABLED_KEY);
        if (enabledState[CONTEXT_SENSING_ENABLED_KEY] !== true) {
            sendResponse({ enabled: false });
            return;
        }
        const now = Date.now();
        const stored = await chrome.storage.local.get(TAB_ACTIVATIONS_KEY);
        const recent = Array.isArray(stored[TAB_ACTIVATIONS_KEY])
            ? stored[TAB_ACTIVATIONS_KEY].filter((timestamp: unknown) => (
                typeof timestamp === 'number' && now - timestamp <= TEN_MINUTES_MS
            ))
            : [];
        sendResponse({ enabled: true, tabSwitches10m: recent.length });
    })().catch(() => sendResponse({ enabled: true, tabSwitches10m: undefined }));
    return true;
});

// The action command (including its keyboard shortcut) opens Chrome's native panel.
// Configure at worker startup as well as installation: workers can be restarted.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
    .catch(error => console.error('[Background] Failed to enable side panel:', error));

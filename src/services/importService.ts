import type { QuickLink } from '../types';

/**
 * Service to handle user-triggered bookmark imports for Gateways.
 */

const isExtensionEnv = typeof chrome !== 'undefined' && !!chrome.runtime && !!chrome.runtime.id;

export interface BookmarkImportItem {
    title: string;
    url: string;
    category: string;
    folderPath: string[];
}

interface BookmarkTreeNodeLike {
    title?: string;
    url?: string;
    children?: BookmarkTreeNodeLike[];
}

const DEFAULT_IMPORT_GROUP = 'Imported Bookmarks';
const FOLDER_PATH_SEPARATOR = ' / ';

const getFolderName = (title?: string): string | null => {
    const trimmed = title?.trim();
    return trimmed ? trimmed : null;
};

/**
 * Recursively walks Chrome's complete bookmark tree while retaining the folder
 * hierarchy. The app currently has one grouping level, so nested folders are
 * represented with their full path (for example "Bookmarks bar / Work / Docs").
 */
export const flattenBookmarks = (
    nodes: BookmarkTreeNodeLike[],
    parentPath: string[] = [],
): BookmarkImportItem[] => {
    const results: BookmarkImportItem[] = [];

    for (const node of nodes) {
        if (node.url && /^https?:\/\//i.test(node.url)) {
            results.push({
                title: node.title?.trim() || 'Untitled',
                url: node.url,
                category: parentPath.length > 0
                    ? parentPath.join(FOLDER_PATH_SEPARATOR)
                    : DEFAULT_IMPORT_GROUP,
                folderPath: [...parentPath],
            });
        }

        if (Array.isArray(node.children)) {
            const folderName = getFolderName(node.title);
            const folderPath = folderName ? [...parentPath, folderName] : parentPath;
            results.push(...flattenBookmarks(node.children, folderPath));
        }
    }

    return results;
};

/**
 * Fetches all bookmark links from the browser.
 */
export const fetchChromeBookmarks = async (): Promise<BookmarkImportItem[]> => {
    if (!isExtensionEnv || !chrome.bookmarks) {
        // Returning five mock records here used to make production web users
        // believe that only five of their real bookmarks had been imported.
        throw new Error('Chrome bookmark access is only available inside the StartlyTab extension.');
    }

    try {
        return await new Promise<BookmarkImportItem[]>((resolve, reject) => {
            chrome.bookmarks.getTree((tree) => {
                if (chrome.runtime?.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                    return;
                }
                if (!tree) return resolve([]);
                resolve(flattenBookmarks(tree));
            });
        });
    } catch (err) {
        console.error('[ImportService] Failed to fetch bookmarks:', err);
        throw err;
    }
};

/**
 * Formats bookmark records into QuickLink objects that can be merged into app state.
 */
export const formatToQuickLinks = (items: BookmarkImportItem[]): QuickLink[] => {
    return items.map((item) => ({
        id: crypto.randomUUID(),
        title: item.title,
        url: item.url,
        icon: null,
        color: '#6366f1',
        category: item.category || DEFAULT_IMPORT_GROUP,
    }));
};

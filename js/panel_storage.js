// Shared by the panel check and write workers (loaded with importScripts).
// A panel is "complete" only when every expected subtile exists with its full size.
// This lets an interrupted download (closed tab, crash, failed write) be detected and removed
// instead of being treated as a cached panel.

function panelError(message, stage) {
    const error = new Error(message);
    error.stage = stage;
    return error;
}

// Runs callback while holding an exclusive per-panel lock so two tabs cannot
// download, validate, or delete the same panel at once.
async function withPanelLock(panel, callback) {
    if (!navigator.locks) {
        throw panelError("This browser does not support Web Locks, so panel storage cannot be managed safely.", "storage");
    }
    return navigator.locks.request(`webptt-panel-${panel}`, {ifAvailable: true}, async (lock) => {
        if (!lock) {
            throw panelError("Another browser tab is currently downloading or checking this panel. Try again when it finishes.", "busy");
        }
        return callback();
    });
}

function expectedSubtileNames([latPrefixes, lonSuffixes]) {
    const names = [];
    for (const lat of latPrefixes) {
        for (const lon of lonSuffixes) names.push(`${lat}${lon}.bin`);
    }
    return names;
}

// Returns "missing", "complete", or "incomplete".
async function getPanelStatus(root, panel, subtileNames, subtileBytes) {
    let dir;
    try {
        dir = await root.getDirectoryHandle(panel, {create: false});
    } catch (error) {
        if (error.name === "NotFoundError") return "missing";
        throw error;
    }
    for (const name of subtileNames) {
        try {
            const file = await (await dir.getFileHandle(name, {create: false})).getFile();
            if (file.size !== subtileBytes) return "incomplete";
        } catch (error) {
            if (error.name === "NotFoundError") return "incomplete";
            throw error;
        }
    }
    return "complete";
}

// Returns "none" (nothing there), "removed", or "failed".
async function removePanel(root, panel) {
    try {
        await root.removeEntry(panel, {recursive: true});
        return "removed";
    } catch (error) {
        if (error.name === "NotFoundError") return "none";
        console.error(`Could not remove panel ${panel}:`, error);
        return "failed";
    }
}

function cleanupNote(cleanup) {
    if (cleanup === "removed") return " Partial data was removed.";
    if (cleanup === "failed") return " Partial data could not be removed; it will be removed the next time this panel is loaded.";
    return "";
}

importScripts("panel_storage.js");

/**
 * @brief Check to see if NASA panel already fully downloaded; remove it if it is incomplete
 * @param {@type Object} params 
 */
self.onmessage = async function(params){
    try{
        const directory_name = params.data.dir_name;
        const names = expectedSubtileNames(params.data.filename_parts);
        const root_dir = await navigator.storage.getDirectory();

        const status = await withPanelLock(directory_name, async () => {
            const current = await getPanelStatus(root_dir, directory_name, names, params.data.subtile_bytes);
            if (current === "incomplete") {
                console.warn(`Panel ${directory_name} is incomplete; removing it.`);
                if (await removePanel(root_dir, directory_name) === "failed") {
                    throw panelError("An incomplete copy of this panel could not be removed.", "storage");
                }
            }
            return current;
        });

        if (status !== "complete") console.log("Need to download NASA IMG.");
        self.postMessage({isAlreadyDownload: status === "complete"});
    }
    catch(err){
        console.error("Could not check panel storage:", err);
        self.postMessage({error: err.message || String(err)});
    }
    self.close();
}
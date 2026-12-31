importScripts("panel_storage.js");

/**
 * @brief Calls writeData() to write height data to Local Private Storage
 * 
 * @param {@type Object} meta_data - info about NASA .img file 
 * @param {@type string} slice_name - file name for this sub-tile 
 * @param {@type Array<ArrayBuffer>} tile_buff_stack - height data for this sub-tile 
 * @returns {@type string}  name - sub-tile written
 */
async function timedWrite(meta_data, slice_name, tile_buff_stack){
    try {
        return await writeData(meta_data, slice_name, tile_buff_stack);
    } catch (error) {
        console.error(`Could not write subtile ${slice_name}:`, error);
        const storageError = new Error(error.message || String(error));
        storageError.stage = "storage";
        throw storageError;
    }
}

/**
 * @brief Writes height data to Local Private Storage
 * @param {@type Object} meta_data - info about NASA .img file
 * @param {@type string} slice_name - file name for this sub-tile 
 * @param {@type Array<ArrayBuffer>} tile_buff_stack - height data for this sub-tile
 * @returns {@type string}  name - sub-tile written
 */
async function writeData(meta_data, slice_name, tile_buff_stack){
    // get root directory
    const root = await navigator.storage.getDirectory();
    // subdirectory
    let filename_parts = meta_data.filename.split('.img');
    let subdir_name = filename_parts[0];

    const sub_dir = await root.getDirectoryHandle(subdir_name, { create: true});
    let full_slice_name = slice_name + '.bin';
    const filehd = await sub_dir.getFileHandle(full_slice_name , {create: true});

    const write_filehd = await filehd.createSyncAccessHandle();

    const MAX_COLS = 5760;
    const MAX_ROWS = 5760;

    try {
        let write_position = 0;
        for(let row = 0; row < MAX_ROWS; row++){
            const typedArry2 = tile_buff_stack[row];
            await write_filehd.write(typedArry2, {at : write_position});
            write_position += typedArry2.byteLength;
        }
    } finally {
        // The handle must be closed even on failure so the partial panel can be removed.
        try { await write_filehd.close(); } catch (closeError) { console.error("Could not close subtile file:", closeError); }
    }

    return full_slice_name;

}

/**
 * @brief Download NASA *.img Panel, Parse into 64 sub-tiles (grouped by quarter-panel) and write to Local Private Storage
 * @param {@type Object} xml_collection -- contains meta data for NASA File
 * @param {@type Array<Array<latitude-prefix>, Array<longitude-suffix>} param1 
 */
async function getLDEM(xml_collection, [lat_prefix, long_suffix], imageBuffer){
    // fetch data
    let fname = xml_collection.filename;

    const ldem_raw_data = imageBuffer;
    // now store as
    let from_pos = 0;
    let to_pos = 0;
    // num of lat and long values per file (2 bytes each)
    const MAX_COLS = 5760;
    const MAX_ROWS = 5760;
    const MAX_COLS__IN_BYTES = MAX_COLS * 2;

    
    
    from_pos = 0;
    to_pos = MAX_COLS * 2 ; // two bytes is one short
  
    /**
     * iterator over latitude-prefix-names 
     */
    for( let lat_name_portion of lat_prefix.reverse()){
        
        console.log(lat_name_portion);

        /**
         * each latitude has 8 corresponding sub-tiles associated with it.
         * l1, l2... contains the data associated with sub-tile (starting from left -- > right)
         */

        console.log("Processing 8 tiles for latitude: " + lat_name_portion);

        const tiles = Array.from({length: 8}, () => []);
        for (let rows = 0; rows < MAX_ROWS; rows++) {
            for (let tileIndex = 0; tileIndex < 8; tileIndex++) {
                const chunk = ldem_raw_data.subarray(from_pos, to_pos); 
                tiles[tileIndex].push(chunk);
                from_pos += MAX_COLS__IN_BYTES;
                to_pos += MAX_COLS__IN_BYTES;
            }
        }
        
        console.log("Processed 8 tiles");

        // now write out the eight tiles for this latitude
        // for each array (stack) write data to Local Private Storage
        let n = "";
        let idx = 0;
/*
        await Promise.all(
            tiles.map(async (tile, index) => {
                const slice_name = lat_name_portion + long_suffix[index];
                n = await writeData(xml_collection, slice_name, tile);
                console.log(`completed tile: ${slice_name} of ${xml_collection.filename}`);
            })
        );
        */

        // Wait for every write to settle so no handle is still open when a failed panel is removed.
        const results = await Promise.allSettled(
            tiles.map((tileData, i) => 
                timedWrite(xml_collection, 
                    lat_name_portion + long_suffix[i], 
                    tileData
                )
            )
        );
        const failed = results.find((result) => result.status === "rejected");
        if (failed) throw failed.reason;
        
    }

    console.log("Loaded file: " + fname);
}

/**
 * Web Worker responsible for:
 * * downloading NASA .img file
 * * parsing .img file into 32 sub-tiles (grouped by quad-panels)
 * * write each sub-tile to Local Private Storage
 * * remove the partially written panel if anything fails
 * 
 * @param {@type Object} params -- parameters passed from parent
 */
self.onmessage = async function(params){
    const panel = params.data.meta.filename;
    const director_name = params.data.dir_name;
    const subtile_names = expectedSubtileNames(params.data.filename_parts);
    let stage = "preparation";
    let cleanup = "none";
    try{
        const origin = "https://pds-geosciences.wustl.edu/lro/lro-l-lola-3-rdr-v1/lrolol_1xxx/data/lola_gdr/cylindrical/img/";
        //const origin = "https://127.0.0.1:5500/img/LOLA_data/ldem512/";
        const root = await navigator.storage.getDirectory();

        const files = await withPanelLock(director_name, async () => {
            try {
                // Another tab may have finished this panel while we waited for the user.
                const existing = await getPanelStatus(root, director_name, subtile_names, params.data.subtile_bytes);
                if (existing === "complete") return subtile_names;
                if (existing === "incomplete" && await removePanel(root, director_name) === "failed") {
                    throw panelError("An incomplete copy of this panel could not be removed.", "storage");
                }

                // fetch file and post messages about prgress to parent "load_resource_main's main_wwt.onmessage"
                const filename = params.data.meta.filename + ".img";
                let imageBuffer = new Uint8Array(2123366400);
                let offset = 0;
                let file_chunkSize = 0;
                const uu = origin + filename;
                stage = "download";
                const response = await fetch(uu);
                if (!response.ok) {
                    stage = "http";
                    throw new Error(`NASA server returned HTTP ${response.status}`);
                }
                for await(const file_chunk of response.body){
                    if (offset + file_chunk.length > imageBuffer.length) {
                        stage = "incomplete";
                        throw new Error(`Download exceeds expected size of ${imageBuffer.length} bytes`);
                    }
                    imageBuffer.set(file_chunk, offset);
                    offset += file_chunk.length;
                    file_chunkSize = file_chunk.length;
                    self.postMessage({mType: 'Status', statusValue: file_chunkSize })
                }
                if (offset !== imageBuffer.length) {
                    stage = "incomplete";
                    throw new Error(`Incomplete download: received ${offset} of ${imageBuffer.length} bytes`);
                }
                self.postMessage({mType: "Complete"});
                stage = "conversion/storage";
                const obj = await getLDEM(params.data.meta, params.data.filename_parts, imageBuffer);
                imageBuffer = null;
                stage = "storage";

                if (await getPanelStatus(root, director_name, subtile_names, params.data.subtile_bytes) !== "complete") {
                    stage = "incomplete";
                    throw new Error("Panel files are missing or have unexpected sizes after writing");
                }
                return subtile_names;
            } catch (error) {
                cleanup = await removePanel(root, director_name);
                throw error;
            }
        });

        console.log(`web worker thread: ${files}`);

        self.postMessage({mType: "Finished", files : files, num_files: files.length});
        self.close();
    }
    catch(err){
        if (err.stage === "storage" || err.stage === "busy" || (stage === "conversion/storage" &&
            (err.name === "QuotaExceededError" || err.name === "NotAllowedError"))) {
            stage = err.stage === "busy" ? "busy" : "storage";
        }
        console.error(`Panel ${panel} failed during ${stage}:`, err);
        self.postMessage({mType: "Error", panel: panel, stage: stage,
            message: (err.message || String(err)) + cleanupNote(cleanup), name: err.name || "Error"});
        self.close();
        return;
    }
    
}




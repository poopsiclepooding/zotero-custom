Zotero.Backup = new (class {
	STARTUP_DELAY = 2 * 60 * 1000;

	TIMER_POLL_INTERVAL = 5 * 60 * 1000;

	// Daily DB copies kept in history/
	KEEP_DB_VERSIONS = 7;

	// Wait after a failed run, multiplied by failures in a row -- never longer than the interval
	RETRY_DELAY = 30 * 60 * 1000;

	// Files failing in a row before the run stops -- more than a few means the connection or
	// account is broken, not the files
	MAX_FAILED_IN_ROW = 5;

	TO_BACKUP_FOLDERS = ['storage', 'styles'];

	_stopping = false;

    _restoring = false;

	_timer = null;

	_prefObserver = null;

	// target id -> promise of its run
	_running = new Map();

	// target id -> provider of its run
	_providers = new Map();

	// target ids being removed -- their run stops like on quit
	_cancelled = new Set();

	// ----------------------------
	// Backup Targets Handling
	// ----------------------------
	//
	// A target is one backup destination. All targets are stored as a JSON array in the
	// 'backup.cloud.targets' pref, e.g.:
	//
	//   {
	//       "id": "k3J9xQ2a",         // random, set once in addTarget() -- never changes
	//       "type": "s3",             // provider type, see Zotero.Backup.Providers
	//       "name": "DO Spaces",      // label shown in settings
	//       "enabled": true,          // whether the scheduler backs it up
	//       "interval": 360,          // minutes between backups
	//       "config": {               // provider-specific settings
	//           "endpoint": "blr1.digitaloceanspaces.com",
	//           "region": "blr1",
	//           "bucket": "papers",
	//           "prefix": "zotero",
	//           "accessKeyID": "DO00..."
	//       }
	//   }
	//
	// - id keys everything else about the target: its state file (<datadir>/backup/<id>.json),
	//   its secret in the login manager, and the _running/_providers maps
	// - config is hashed into state.configHash, so changing it (new bucket, endpoint...)
	//   resets the state and re-uploads everything. Keep name/enabled/interval outside
	//   config so editing them doesn't reset the state
	// - Secrets (e.g. the S3 secret key) are never stored in config -- the pref is plain text

	getTargets() {
		try {
			return JSON.parse(Zotero.Prefs.get('backup.cloud.targets') || '[]');
		}
		catch (e) {
			Zotero.logError(e);
			return [];
		}
	}

	setTargets(targets) {
		Zotero.Prefs.set('backup.cloud.targets', JSON.stringify(targets));
	}

	addTarget(type, name, interval = 360, config = {}) {
		let target = {
			id: Zotero.Utilities.randomString(8),
			type,
			name,
			enabled: true,
			interval,
			config
		};
		this.setTargets([...this.getTargets(), target]);
		return target;
	}

	async removeTarget(targetID) {
		this.setTargets(this.getTargets().filter(t => t.id != targetID));

		// Cancel any running backups -- mark it first so the aborted upload isn't treated as one bad file
		this._cancelled.add(targetID);
		this._providers.get(targetID)?.cancel();

		// Wait for the cancelled run to end -- its catch saves the state, which would
		// re-create the file deleted below
		await this._running.get(targetID)?.catch(() => {});
		this._cancelled.delete(targetID);

		// Delete its state file
		let statePath = PathUtils.join(Zotero.DataDirectory.dir, 'backup', targetID + '.json');
		await IOUtils.remove(statePath, { ignoreAbsent: true });

        // Remove the secrets of the target
        await Zotero.Backup.Providers.removeSecret(targetID);
	}

	// ----------------------------
	// Backup State Handling
	// ----------------------------
	//
	// State is what this computer knows about one target's backup. Each target has its own
	// file at <datadir>/backup/<targetID>.json, read fresh on every load, e.g.:
	//
	//   {
	//       "configHash": "5d41402a...",      // md5 of type + config -- a mismatch resets the state
	//       "lastSuccess": 1763719200,        // seconds -- when the last backup finished
	//       "lastError": null,                // message of the last failure, null after a success
	//       "lastAttempt": 1763722800,        // seconds -- when the last failed run happened
	//       "failures": 0,                    // failed runs in a row, reset on success -- delays retries
	//       "dbHash": "9e107d9d...",          // md5 of the last uploaded DB snapshot
	//       "dbSize": 104857600,              // bytes of the last uploaded DB snapshot, for the manifest
	//       "history": [                      // daily DB copies in the bucket, oldest first
	//           "history/2026-11-15.sqlite",
	//           "history/2026-11-21.sqlite"
	//       ],
	//       "stats": {                        // summary of the last successful run, for settings
	//           "dbUploaded": true,           // whether the DB changed and was uploaded
	//           "uploaded": 12,               // files uploaded this run (new or changed)
	//           "bytes": 21474836480,         // total size of files uploaded in this run
	//           "failed": 0                   // files that couldn't be uploaded -- retried next run
	//       },
	//       "files": {                        // every file already in the bucket
	//           "storage/ABCD1234/paper.pdf": { "size": 2483012, "mtime": 1763630011000 }
	//       }
	//   }
	//
	// - files is keyed by the path relative to the data dir with forward slashes -- the same
	//   key used in the bucket. A file is uploaded only if it's missing here or its size/mtime changed
	// - _backUpDB/_backUpFiles update dbHash/files in place, and state is saved during the
	//   run, so a crash or quit resumes instead of re-uploading
	// - A run loads state once and passes it along -- reloading mid-run would read an older copy
	// - stats is only for display -- set by _runInternal on success, null before the first one
	// - Only local bookkeeping -- deleting the file is safe, the next run just re-uploads everything

	async _loadState(target) {
		let statePath = PathUtils.join(Zotero.DataDirectory.dir, 'backup', target.id + '.json');
		let saved = null;
		try {
			saved = await IOUtils.readJSON(statePath);
		}
		catch (e) {
			// No file yet means first backup of this target, anything else is error
			if (e.name != 'NotFoundError') {
				Zotero.logError(e);
			}
		}

		// Defaults fill anything missing
		let state = Object.assign({
			lastSuccess: 0,
			lastError: null,
			lastAttempt: 0,
			failures: 0,
			configHash: null,
			dbHash: null,
			dbSize: null,
			history: [],
			stats: null,
			files: {}
		}, saved);

		// Destination changed (bucket, endpoint, path...) -- start fresh so everything re-uploads
		let config = target.config || {};
		let configHash = Zotero.Utilities.Internal.md5(target.type + JSON.stringify(config, Object.keys(config).sort()));
		if (state.configHash != configHash) {
			state.configHash = configHash;
			state.dbHash = null;
			state.files = {};
			state.lastSuccess = 0;
			state.failures = 0;
		}

		return state;
	}

	async _saveState(target, state) {
		let stateDir = PathUtils.join(Zotero.DataDirectory.dir, 'backup');
		let statePath = PathUtils.join(stateDir, target.id + '.json');

		// Folder doesn't exist before the first save
		await IOUtils.makeDirectory(stateDir, { ignoreExisting: true });

		// Write to a temp file then rename, so a crash mid-write can't corrupt the state
		await IOUtils.writeJSON(statePath, state, { tmpPath: statePath + '.tmp' });
	}

	// ----------------------------
	// Manifest File Handling
	// ----------------------------
	//
	// The manifest describes the last complete backup in the bucket. It's uploaded to
	// <prefix>/manifest.json at the end of each successful run, e.g.:
	//
	//   {
	//       "version": 1,                         // manifest format, bumped if this layout changes
	//       "createdAt": "2026-11-21T10:00:00Z",  // when this backup finished
	//       "zoteroVersion": "7.1.0",             // a newer DB can't be opened by an older Zotero
	//       "db": {
	//           "key": "db/9e107d9d....sqlite",   // latest DB snapshot, named by its hash -- never overwritten
	//           "hash": "9e107d9d...",            // md5, to check a restored download is complete
	//           "size": 104857600
	//       },
	//       "history": [                          // older daily DB copies, oldest first
	//           "history/2026-11-15.sqlite",
	//           "history/2026-11-21.sqlite"
	//       ],
	//       "files": {                            // same map as state.files
	//           "storage/ABCD1234/paper.pdf": { "size": 2483012, "mtime": 1763630011000 }
	//       }
	//   }
	//
	// - The state is local bookkeeping and is lost with the computer -- the manifest lives in the
	//   bucket, so restore can still use it
	// - Uploaded last, after the DB and files, so it never points at a half-finished backup
	// - Each DB snapshot gets its own key, and older ones are deleted only after the new manifest
	//   is up -- a failed run can't replace the DB the current manifest points to
	// - files lists only what existed locally at that backup -- deleted files stay in the
	//   bucket but aren't in the manifest, so restore skips them

	// Build the manifest for the backup just completed
	_makeManifest(state) {
		return {
			version: 1,
			createdAt: new Date().toISOString(),
			zoteroVersion: Zotero.version,
			db: {
				key: `db/${state.dbHash}.sqlite`,
				hash: state.dbHash,
				size: state.dbSize
			},
			history: state.history,
			files: state.files
		};
	}

	// ----------------------------
	// Helpers
	// ----------------------------

	async _listLocalFiles() {
		let dataDir = Zotero.DataDirectory.dir;
		let baseDepth = PathUtils.split(dataDir).length;
		let files = {};

		let walk = async (dir) => {
			let children;
			try {
				children = await IOUtils.getChildren(dir);
			}
			catch (e) {
				// A root that doesn't exist yet
				if (e.name == 'NotFoundError') {
					return;
				}
				throw e;
			}

			for (let path of children) {
				if (this._skipFile(PathUtils.filename(path))) {
					continue;
				}

				let info;
				try {
					info = await IOUtils.stat(path);
				}
				catch (e) {
					// Deleted after listing (e.g. a temp file) -- just skip it
					if (e.name == 'NotFoundError') {
						continue;
					}
					throw e;
				}

				if (info.type == 'directory') {
					await walk(path);
					continue;
				}

				let key = PathUtils.split(path).slice(baseDepth).join('/');
				files[key] = { path, size: info.size, mtime: info.lastModified };
			}
		};

		for (let root of this.TO_BACKUP_FOLDERS) {
			await walk(PathUtils.join(dataDir, root));
		}

		return files;
	}

	// Skip the full-text cache, temp files and dotfiles -- but keep the reader's saved position
	_skipFile(name) {
		if (name == '.zotero-reader-state') {
			return false;
		}
		return name.startsWith('.') || name.endsWith('.tmp') || name.endsWith('.part');
	}

	// Whether a run should stop -- Zotero is quitting or the target is being removed
	_shouldStop(target) {
		return this._stopping || this._cancelled.has(target.id);
	}

	// ----------------------------
	// Initialization and Shutdown
	// ----------------------------

	init() {
		this._stopping = false;

		// Add observer for backup target changes in setting
		this._prefObserver = Zotero.Prefs.registerObserver('backup.cloud.targets', () => this._onPrefChange());

		// Setup the scheduler
		if (this._hasEnabled()) {
			this._schedule(this.STARTUP_DELAY);
		}

		// Once DB schema is updated run the DB merge if a restore job left it
		Zotero.Schema.schemaUpdatePromise
			.then(() => this._applyPendingMerge())
			.catch(e => Zotero.logError(e));
	}

	_onPrefChange() {
		// Any target change starts the _timer again
		if (this._hasEnabled()) {
			this._schedule(this.STARTUP_DELAY);
		}
		// Clean old timer since all backups disabled
		else if (this._timer) {
			clearTimeout(this._timer);
			this._timer = null;
		}
	}

	_hasEnabled() {
		// Check if any backup target is enabled
		return this.getTargets().some(target => target.enabled);
	}

	async _applyPendingMerge() {
		let mergePath = PathUtils.join(Zotero.DataDirectory.dir, 'backup', 'restore-merge.json');
		let merge;
		try {
			merge = await IOUtils.readJSON(mergePath);
		}
		catch (e) {
			// No restore pending
			if (e.name == 'NotFoundError') {
				return;
			}
			throw e;
		}

		if (merge.version != 1) {
			throw new Error(`Unsupported restore merge version ${merge.version}`);
		}

		this._restoring = true;
		try {
			// Relation URIs and note citations contain the local user key -- use the restored DB's
			let newKey = Zotero.Users.getLocalUserKey();
			if (merge.localUserKey && merge.localUserKey != newKey) {
				let from = `/users/local/${merge.localUserKey}/`;
				let to = `/users/local/${newKey}/`;
				merge = JSON.parse(JSON.stringify(merge).replaceAll(from, to));
			}

			// Collections first -- searches and items refer to them by key
			let failed = [];
			failed.push(...await this._applyUpserts(Zotero.Collections, Zotero.Collection, this._sortByParent(merge.collections.upsert, 'parentCollection')));
			failed.push(...await this._applyUpserts(Zotero.Searches, Zotero.Search, merge.searches.upsert));
			failed.push(...await this._applyUpserts(Zotero.Items, Zotero.Item, this._sortByParent(merge.items.upsert, 'parentItem')));

			// Deletes after all upserts -- items, then searches, then collections
			failed.push(...await this._applyDeletes(Zotero.Items, merge.items.delete));
			failed.push(...await this._applyDeletes(Zotero.Searches, merge.searches.delete));
			failed.push(...await this._applyDeletes(Zotero.Collections, merge.collections.delete));

			// Feeds only the old local DB had -- their items are fetched again, not merged
			for (let info of merge.feeds) {
				if (Zotero.Feeds.getByURL(info.url)) {
					continue;
				}
				try {
					let feed = new Zotero.Feed(info);
					await feed.saveTx();
					feed.updateFeed().catch(e => Zotero.logError(e));
				}
				catch (e) {
					Zotero.logError(e);
					failed.push(info.url);
				}
			}

			if (failed.length) {
				Zotero.logError(new Error(`Restore merge: ${failed.length} object(s) couldn't be applied -- `
					+ failed.slice(0, 10).join(', ')));
			}
			else {
				Zotero.debug("Backup: restore merge applied");
			}

			await IOUtils.remove(mergePath);
		}
		finally {
			this._restoring = false;
		}
	}

	// Parents before children -- parentProp is 'parentItem' or 'parentCollection'
	// A parent that isn't in the list is already in the restored DB, so its children come first
	_sortByParent(jsons, parentProp) {
		let byKey = new Map(jsons.map(json => [json.key, json]));
		let depth = (json) => {
			let d = 0;
			let parentKey = json[parentProp];
			// Walk up while the parent is also being merged -- the limit stops a loop in broken data
			while (parentKey && byKey.has(parentKey) && d < 100) {
				d += 1;
				parentKey = byKey.get(parentKey)[parentProp];
			}
			return d;
		};
		return [...jsons].sort((a, b) => depth(a) - depth(b));
	}

	// Create or update each object from its JSON -- returns keys that failed
	async _applyUpserts(objectsClass, ObjectClass, jsons) {
		let libraryID = Zotero.Libraries.userLibraryID;
		let failed = [];
		for (let json of jsons) {
			// Quitting -- stop, the file stays and the merge runs again at next startup
			if (this._stopping) {
				throw new Error("Restore merge interrupted");
			}
			try {
				let obj = await objectsClass.getByLibraryAndKeyAsync(libraryID, json.key);
				if (!obj) {
					// Not in the restored DB -- create it with the same key, like sync does
					obj = new ObjectClass();
					obj.libraryID = libraryID;
					obj.key = json.key;
					await obj.loadPrimaryData();
				}
				obj.fromJSON(json, { strict: true });
				await obj.saveTx({
					skipEditCheck: true,
					skipDateModifiedUpdate: true,
					skipSelect: true
				});
			}
			catch (e) {
				Zotero.logError(e);
				failed.push(json.key);
			}
		}
		return failed;
	}

	// Erase each object -- returns keys that failed
	async _applyDeletes(objectsClass, keys) {
		let libraryID = Zotero.Libraries.userLibraryID;
		let failed = [];
		for (let key of keys) {
			if (this._stopping) {
				throw new Error("Restore merge interrupted");
			}
			try {
				let obj = await objectsClass.getByLibraryAndKeyAsync(libraryID, key);
				// Already gone -- e.g. a child erased with its parent just before
				if (!obj) {
					continue;
				}
				await obj.eraseTx();
			}
			catch (e) {
				Zotero.logError(e);
				failed.push(key);
			}
		}
		return failed;
	}

	shutdown() {
		this._stopping = true;

		// Remove the observer
		if (this._prefObserver) {
			Zotero.Prefs.unregisterObserver(this._prefObserver);
			this._prefObserver = null;
		}

		// Stop the scheduler
		if (this._timer) {
			clearTimeout(this._timer);
			this._timer = null;
		}

		// Abort uploads in progress
		for (let provider of this._providers.values()) {
			provider.cancel();
		}
	}



	// ----------------------------
	// Timer to Check Due Backups
	// ----------------------------

	async _isDue(target) {
		let state = await this._loadState(target);
		let now = Date.now();

		// lastSuccess is in seconds, interval in minutes so normalize to ms
		let lastSuccess = (state.lastSuccess || 0) * 1000;
		let interval = target.interval * 60 * 1000;

		// After failures, wait 30 min, 60 min... before retrying, so a broken target doesn't
		// snapshot the DB every poll
		if (state.failures) {
			let retryDelay = Math.min(interval, this.RETRY_DELAY * state.failures);
			if (now < state.lastAttempt * 1000 + retryDelay) {
				return false;
			}
		}

		return now >= lastSuccess + interval;
	}

	_schedule(delay) {
		if (this._timer) {
			clearTimeout(this._timer);
		}
		this._timer = setTimeout(() => this._onTimer(), delay);
	}

	async _onTimer() {
		this._timer = null;
		if (this._stopping) {
			return;
		}
		// A run or a restore is still going -- check again later instead of overlapping it
		if (this._running.size || this._restoring) {
			this._schedule(this.TIMER_POLL_INTERVAL);
			return;
		}

		// Back up each due target, one after another -- DB allows one online backup at a time
		for (let target of this.getTargets()) {
			if (this._stopping) {
				break;
			}
			if (!target.enabled) {
				continue;
			}

			// Check whether target is due
			try {
				if (await this._isDue(target)) {
					await this.run(target.id);
				}
			}
			catch (e) {
				Zotero.logError(e);
			}
		}

		// Check again after the poll interval, unless a pref change already set a timer during the runs
		if (!this._stopping && !this._timer && this._hasEnabled()) {
			this._schedule(this.TIMER_POLL_INTERVAL);
		}
	}

	// ----------------------------
	// Backup Handling
	// ----------------------------

	async run(targetID) {
		// If already backing up then don't start new
		if (this._running.has(targetID)) {
			return this._running.get(targetID);
		}

		// Restore is replacing local files -- backing them up now would upload a half-restored library
		if (this._restoring) {
			throw new Error("Restore in progress -- try again after it finishes");
		}

		// Check that the target exists
		let target = this.getTargets().find(t => t.id == targetID);
		if (!target) {
			throw new Error(`Backup target '${targetID}' not found`);
		}

		// Run the backup for the target
		let promise = this._runInternal(target);
		this._running.set(targetID, promise);
		try {
			return await promise;
		}
		finally {
			this._running.delete(targetID);
		}
	}

	async _runInternal(target) {
		// Load the current metadata of this target's backup
		let state = await this._loadState(target);

		try {
			// Zotero is locked during DB upgrades/restores -- don't snapshot then
			if (Zotero.locked) {
				throw new Error("Zotero is locked");
			}

			// Create the storage provider with its saved config and secret
			let provider = await Zotero.Backup.Providers.create(target);
			this._providers.set(target.id, provider);

			// Removed while the provider was being created -- removeTarget() had nothing to cancel yet
			if (!this.getTargets().some(t => t.id == target.id)) {
				throw new Error("Backup target was removed");
			}

			// Test whether provider connections are working
			await provider.test();

			// Back up the DB -- updates state.dbHash, returns whether it was uploaded
			let dbUploaded = await this._backUpDB(target, state, provider);

			// Back up the files -- updates state.files, returns { numUploaded, uploadedBytes, failed, stopped }
			let fileMetadata = await this._backUpFiles(target, state, provider);

			if (fileMetadata.stopped) {
				await this._saveState(target, state);
				return null;
			}

			// Make the manifest file
			await this._backupManifest(target, state, provider);

			// Update the state
			state.lastSuccess = Math.floor(Date.now() / 1000);
			// Some files failed -- the run still counts, they're retried next time
			let failed = fileMetadata.failed;
			state.lastError = failed.length
				? `${failed.length} file(s) failed to upload -- ${failed[0].key}: ${failed[0].message}`
				: null;
			state.failures = 0;
			state.stats = {
				dbUploaded,
				uploaded: fileMetadata.numUploaded,
				bytes: fileMetadata.uploadedBytes,
				failed: failed.length
			};
			await this._saveState(target, state);
			return state.stats;
		}
		catch (e) {
			// Quitting or removing cancels the upload -- that's not a real error
			if (!this._shouldStop(target)) {
				state.lastError = e.message;
				state.lastAttempt = Math.floor(Date.now() / 1000);
				state.failures += 1;
			}
			await this._saveState(target, state);
			throw e;
		}
		finally {
			this._providers.delete(target.id);
		}
	}

	async _backUpDB(target, state, provider) {
		// Make the suffix for backup file
		let suffix = 'cloud-' + target.id;
		if (!await Zotero.DB.backUpDatabase({ suffix, online: true })) {
			// No DB in the bucket yet -- a backup without it is useless, so fail and show it
			if (!state.dbHash) {
				throw new Error("Database snapshot failed -- will retry");
			}
			// Zotero's own backup is running -- keep the last uploaded DB, try again next run
			Zotero.debug("Backup: database snapshot skipped -- keeping the last uploaded copy");
			return false;
		}

		let snapshotPath = Zotero.DB.path + '.' + suffix + '.bak';

		try {
			// Removed or quitting during the snapshot -- don't upload it
			if (this._shouldStop(target)) {
				throw new Error("Backup cancelled");
			}

			// Hash the contents of DB and compare with prev hash
			let newDBHash = await Zotero.Utilities.Internal.md5Async(snapshotPath);
			if (newDBHash == state.dbHash) {
				return false;
			}

			// Own key per snapshot -- the current manifest's DB stays until a new manifest replaces it
			await provider.put(`db/${newDBHash}.sqlite`, snapshotPath);

			// Today's copy -- re-uploading the same day overwrites it, so each day keeps its last version
			let now = new Date();
			let today = [
				now.getFullYear(),
				String(now.getMonth() + 1).padStart(2, '0'),
				String(now.getDate()).padStart(2, '0')
			].join('-');
			await provider.put(`history/${today}.sqlite`, snapshotPath);

			// Keep the newest KEEP_DB_VERSIONS days -- YYYY-MM-DD sorts oldest first
			let history = (await provider.list('history/')).sort();
			for (let key of history.slice(0, -this.KEEP_DB_VERSIONS)) {
				await provider.delete(key);
			}

			// Save the new hash, size and history in the state -- the snapshot is deleted below
			state.dbHash = newDBHash;
			state.dbSize = (await IOUtils.stat(snapshotPath)).size;
			state.history = history.slice(-this.KEEP_DB_VERSIONS);
			return true;
		}
		finally {
			await IOUtils.remove(snapshotPath, { ignoreAbsent: true });
		}
	}

	async _backUpFiles(target, state, provider) {
		// Get a list of all files and their metadata on local
		let localFiles = await this._listLocalFiles();

		// Get a list of all files and their metadata already uploaded
		let uploadedFiles = state.files;

		// Drop files deleted locally from the state -- the bucket keeps its copy
		for (let key of Object.keys(state.files)) {
			if (!localFiles[key]) {
				delete state.files[key];
			}
		}

		// Compare the lists to find new/updated files
		let toUploadFiles = Object.keys(localFiles).filter((key) => {
			let old = uploadedFiles[key];
			return !old || old.size !== localFiles[key].size || old.mtime !== localFiles[key].mtime;
		});

		// Loop to upload the files
		let numUploaded = 0;
		let uploadedBytes = 0;
		let failed = [];
		let failedInRow = 0;
		for (let key of toUploadFiles) {
			// Watch if zotero stopped or the target is being removed
			if (this._shouldStop(target)) {
				return { numUploaded, uploadedBytes, failed, stopped: true };
			}

			// Upload the file to the provider
			let { path, size, mtime } = localFiles[key];
			try {
				await provider.put(key, path);
			}
			catch (e) {
				// Quitting or removing cancels the upload -- not the file's fault
				if (this._shouldStop(target)) {
					return { numUploaded, uploadedBytes, failed, stopped: true };
				}

				// Many in a row -- connection or account is broken, stop the run
				failedInRow += 1;
				if (failedInRow >= this.MAX_FAILED_IN_ROW) {
					throw e;
				}

				// One bad file (locked, too big...) -- skip it, it's retried next run
				Zotero.logError(e);
				failed.push({ key, message: e.message });
				continue;
			}
			failedInRow = 0;

			// Record the stats and update the state
			state.files[key] = { size, mtime };
			numUploaded += 1;
			uploadedBytes += size;

			// Save state after every 50 files (prevention against a crash)
			if (numUploaded % 50 == 0) {
				await this._saveState(target, state);
			}
		}

		// Return the stats
		return { numUploaded, uploadedBytes, failed, stopped: false };
	}

	// Upload the manifest -- only called after the DB and files finished
	async _backupManifest(target, state, provider) {
		let manifest = this._makeManifest(state);
		await provider.putString('manifest.json', JSON.stringify(manifest));

		// Nothing points at older DB snapshots now -- delete them
		try {
			for (let key of await provider.list('db/')) {
				if (key != manifest.db.key) {
					await provider.delete(key);
				}
			}
		}
		catch (e) {
			// Only leftover copies -- the backup itself is complete, the next run retries
			Zotero.logError(e);
		}
	}

	// ----------------------------
	// Restore Any Backup
	// ----------------------------

	async _restoreFiles(provider, manifest) {
		// Get list of all manifest files
		let cloudFiles = manifest.files;

		// Get list of all local files
		let localFiles = await this._listLocalFiles();

		// Compare with manifest
		let selectedFiles = [];
		for (let key in cloudFiles) {
			let local = localFiles[key];
			// If file in cloud but not local or cloud newer than local - add
			if (!local || cloudFiles[key].mtime > local.mtime) {
				selectedFiles.push(key);
			}
		}

		// Downloaded selected files
		let dataDir = Zotero.DataDirectory.dir;
		for (let key of selectedFiles) {
			if (this._stopping) {
				throw new Error("Restore cancelled");
			}

			// Make the path
			let parts = key.split('/');
			if (!this.TO_BACKUP_FOLDERS.includes(parts[0]) || parts.includes('..')) {
				continue;
			}
			let path = PathUtils.join(dataDir, ...parts);
			await IOUtils.makeDirectory(PathUtils.parent(path), { createAncestors: true, ignoreExisting: true });

			// Download the file
			await provider.get(key, path);

			// Update mtime to as it was on cloud (downloaded files pick up the time of download as the mtime)
			await IOUtils.setModificationTime(path, cloudFiles[key].mtime);
		}
	}

	// key -> clientDateModified of one object type, from the backup DB
	async _readBackupTimes(conn, table, libraryID) {
		let map = new Map();
		let rows = await conn.execute(`SELECT key, clientDateModified FROM ${table} WHERE libraryID = ?`, [libraryID]);
		for (let row of rows) {
			map.set(row.getResultByName('key'), row.getResultByName('clientDateModified'));
		}
		return map;
	}

	// Same from the local DB -- Zotero.DB rows have plain properties
	async _readLocalTimes(table, libraryID) {
		let map = new Map();
		let rows = await Zotero.DB.queryAsync(`SELECT key, clientDateModified FROM ${table} WHERE libraryID = ?`, [libraryID]);
		for (let row of rows) {
			map.set(row.key, row.clientDateModified);
		}
		return map;
	}

	// key -> dateDeleted of one object type's permanent deletions, from the backup DB
	async _readBackupDeletes(conn, typeID, libraryID) {
		let map = new Map();
		let rows = await conn.execute(
			"SELECT key, dateDeleted FROM syncDeleteLog WHERE syncObjectTypeID = ? AND libraryID = ?",
			[typeID, libraryID]
		);
		for (let row of rows) {
			map.set(row.getResultByName('key'), row.getResultByName('dateDeleted'));
		}
		return map;
	}

	// Same from the local DB
	async _readLocalDeletes(typeID, libraryID) {
		let map = new Map();
		let rows = await Zotero.DB.queryAsync(
			"SELECT key, dateDeleted FROM syncDeleteLog WHERE syncObjectTypeID = ? AND libraryID = ?",
			[typeID, libraryID]
		);
		for (let row of rows) {
			map.set(row.key, row.dateDeleted);
		}
		return map;
	}

	// Decide for one object type what local wins -- returns { upsert: [json], delete: [keys] }
	// The backup DB is the base after restart, so only local changes that should win are listed
	async _compareTables(conn, { table, typeID, objectsClass }, backupLibraryID, localLibraryID) {
		let backup = await this._readBackupTimes(conn, table, backupLibraryID);
		let local = await this._readLocalTimes(table, localLibraryID);
		let backupDeleted = await this._readBackupDeletes(conn, typeID, backupLibraryID);
		let localDeleted = await this._readLocalDeletes(typeID, localLibraryID);

		// Dates are UTC 'YYYY-MM-DD HH:MM:SS' strings -- string comparison orders them correctly
		let upsertKeys = [];
		let deleteKeys = [];

		// Keys local has
		for (let [key, localTime] of local) {
			let backupTime = backup.get(key);
			if (backupTime !== undefined) {
				// Both have it -- local wins only if it's newer
				if (localTime > backupTime) {
					upsertKeys.push(key);
				}
			}
			else {
				// Only local -- unless the backup deleted it after local last changed it
				let deletedAt = backupDeleted.get(key);
				if (!deletedAt || localTime > deletedAt) {
					upsertKeys.push(key);
				}
			}
		}

		// Keys only the backup has -- delete if local deleted them after the backup's last change
		for (let [key, backupTime] of backup) {
			if (local.has(key)) {
				continue;
			}
			let deletedAt = localDeleted.get(key);
			if (deletedAt && deletedAt > backupTime) {
				deleteKeys.push(key);
			}
		}

		// Phase 2 can't read the local DB after restart, so save the winning objects now
		let upsert = [];
		for (let key of upsertKeys) {
			let obj = await objectsClass.getByLibraryAndKeyAsync(localLibraryID, key);
			if (!obj) {
				continue;
			}
			upsert.push(obj.toJSON({
				mode: 'full',
				includeKey: true,
				includeDate: true,
				// Don't read files for mtime/md5 -- files are restored separately
				skipStorageProperties: true
			}));
		}

		return { upsert, delete: deleteKeys };
	}

	// Compare the backup DB with the local one -- returns the merge applied after restart
	async _compareDBs(backupConn) {
		// Compare versions
		let backupVersion = (await backupConn.execute(
			"SELECT version FROM version WHERE schema = 'userdata'"
		))[0].getResultByName('version');
		if (backupVersion > await Zotero.Schema.getDBVersion('userdata')) {
			throw new Error("Backup is from a newer version of Zotero -- update Zotero to restore it");
		}

		// libraryID for both DBs
		let backupLibraryID = (await backupConn.execute(
			"SELECT libraryID FROM libraries WHERE type = 'user'"
		))[0].getResultByName('libraryID');
		let localLibraryID = Zotero.Libraries.userLibraryID;

		// syncObjectTypeID: 1 collection, 3 item, 4 search (resource/schema/system.sql)
		let collections = await this._compareTables(backupConn,
			{ table: 'collections', typeID: 1, objectsClass: Zotero.Collections },
			backupLibraryID, localLibraryID);
		let searches = await this._compareTables(backupConn,
			{ table: 'savedSearches', typeID: 4, objectsClass: Zotero.Searches },
			backupLibraryID, localLibraryID);
		let items = await this._compareTables(backupConn,
			{ table: 'items', typeID: 3, objectsClass: Zotero.Items },
			backupLibraryID, localLibraryID);

		// Feeds only local has -- re-created after restart, their items are fetched again
		let backupURLs = new Set();
		for (let row of await backupConn.execute("SELECT url FROM feeds")) {
			backupURLs.add(row.getResultByName('url'));
		}
		let feeds = Zotero.Feeds.getAll()
			.filter(feed => !backupURLs.has(feed.url))
			.map(feed => ({
				url: feed.url,
				name: feed.name,
				refreshInterval: feed.refreshInterval,
				cleanupReadAfter: feed.cleanupReadAfter,
				cleanupUnreadAfter: feed.cleanupUnreadAfter
			}));

		return {
			version: 1,
			// Relation URIs in the JSON contain this key -- phase 2 swaps in the restored DB's key
			localUserKey: Zotero.Users.getLocalUserKey(),
			collections,
			searches,
			items,
			feeds
		};
	}

	async restore(targetID) {
		// Get the target formm ID
		let target = this.getTargets().find(t => t.id == targetID);
		if (!target) {
			throw new Error(`Backup target '${targetID}' not found`);
		}

		// Only one restore at a time
		if (this._restoring) {
			throw new Error("Restore already in progress");
		}
		// No restore if ongoing backup
		if (this._running.size) {
			throw new Error("A backup is running -- try again when it finishes");
		}
		this._restoring = true;

		// Declared outside the try, so the catch can clean them up
		let restorePath = Zotero.DB.path + '.restore.tmp';
		let repairPath = Zotero.DB.path + '.repair.tmp';
		let mergePath = PathUtils.join(Zotero.DataDirectory.dir, 'backup', 'restore-merge.json');

		try {
			// Zotero is locked during DB upgrades/restores -- don't snapshot then
			if (Zotero.locked) {
				throw new Error("Zotero is locked");
			}

			// Create the storage provider with its saved config and secret
			let provider = await Zotero.Backup.Providers.create(target);
			this._providers.set(target.id, provider);

			// Removed while the provider was being created -- removeTarget() had nothing to cancel yet
			if (!this.getTargets().some(t => t.id == target.id)) {
				throw new Error("Restore target was removed");
			}

			// Test whether provider connections are working
			await provider.test();

			// Get the manifest and verify validity
			let manifest;
			try {
				manifest = JSON.parse(await provider.getString('manifest.json'));
			}
			catch (e) {
				// Not there yet (no finished backup), or the file is broken
				throw new Error(`No valid backup found for '${target.name}': ${e.message}`);
			}
			if (manifest.version != 1 || !manifest.db?.key || !manifest.files) {
				throw new Error(`Unsupported backup manifest (version ${manifest.version})`);
			}

			// Restore all the files
			await this._restoreFiles(provider, manifest);

			// Download the backup DB
			await provider.get(manifest.db.key, restorePath);

			// Check the download is complete and is the DB the manifest describes
			if (await Zotero.Utilities.Internal.md5Async(restorePath) != manifest.db.hash) {
				await IOUtils.remove(restorePath, { ignoreAbsent: true });
				throw new Error("Downloaded database doesn't match the backup -- not restoring it");
			}

			// Open backup DB and compare with current local DB
			let merge;
			let conn = await Zotero.DB.Sqlite.openConnection({ path: restorePath, readOnly: true });
			try {
				merge = await this._compareDBs(conn);
			}
			finally {
				await conn.close();
				// Opening can leave -wal/-shm files next to it
				for (let suffix of ['-journal', '-wal', '-shm']) {
					await IOUtils.remove(restorePath + suffix, { ignoreAbsent: true });
				}
			}

			// Write the merge instruction file
			await IOUtils.makeDirectory(PathUtils.parent(mergePath), { ignoreExisting: true });
			await IOUtils.writeJSON(mergePath, merge, { tmpPath: mergePath + '.tmp' });

			// Copy of the current DB, in case the restore isn't what was wanted
			await Zotero.DB.backUpDatabase({ suffix: 'before-restore', online: true });

			// Update the state
			let state = await this._loadState(target);
			state.files = { ...manifest.files };
			await this._saveState(target, state);

			// Delete any leftover record so that startup runs the integrity check of this download
			await IOUtils.remove(repairPath + '.verified', { ignoreAbsent: true });
			// Rename the backup DB to repair so startup can pick it up
			await IOUtils.move(restorePath, repairPath);

			// Restart Zotero
			Zotero.Utilities.Internal.quit(true);
		}
		catch (e) {
			await IOUtils.remove(restorePath, { ignoreAbsent: true });
			await IOUtils.remove(mergePath, { ignoreAbsent: true });
			throw e;
		}
		finally {
			this._restoring = false;
			this._providers.delete(target.id);
		}
	}
})();

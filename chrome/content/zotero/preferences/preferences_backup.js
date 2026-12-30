"use strict";

Zotero_Preferences.Backup = {
	// Selected target id -- null while filling in a new one
	_targetID: null,

	_adding: false,

	_prefObserver: null,

	init() {
		// Targets can change from Back Up Now or another window -- keep the menu current
		this._prefObserver = Zotero.Prefs.registerObserver('backup.cloud.targets', () => this._refreshMenu());
		this._refreshMenu();
	},

	uninit() {
		// Remove the observer so it doesn't outlive the window
		if (this._prefObserver) {
			Zotero.Prefs.unregisterObserver(this._prefObserver);
			this._prefObserver = null;
		}
	},

	_getTarget() {
		return Zotero.Backup.getTargets().find(t => t.id == this._targetID) || null;
	},

	_refreshMenu() {
		let menu = document.getElementById('backup-target-menu');
		let targets = Zotero.Backup.getTargets();

		menu.removeAllItems();
		for (let target of targets) {
			menu.appendItem(target.name, target.id);
		}

		// Keep the selection if it still exists, otherwise pick the first target
		if (!this._adding && !targets.some(t => t.id == this._targetID)) {
			this._targetID = targets.length ? targets[0].id : null;
		}
		if (this._targetID) {
			menu.value = this._targetID;
		}
		menu.disabled = !targets.length;
		document.getElementById('backup-remove').disabled = !this._targetID || this._adding;

		this._fillForm();
	},

	onTargetSelect() {
		this._adding = false;
		this._targetID = document.getElementById('backup-target-menu').value;
		document.getElementById('backup-remove').disabled = false;
		this._fillForm();
	},

	async newTarget() {
		this._adding = true;
		this._targetID = null;
		document.getElementById('backup-remove').disabled = true;
		this._fillForm();
		let nameInput = document.getElementById('backup-name');
		nameInput.value = await document.l10n.formatValue('preferences-backup-new-target-name');
		nameInput.focus();
		nameInput.select();
	},

	// Show the selected target (or empty defaults for a new one) in the form
	_fillForm() {
		let target = this._adding ? null : this._getTarget();
		let form = document.getElementById('backup-form');
		form.hidden = !this._adding && !target;
		if (form.hidden) {
			return;
		}

		let config = target?.config || {};
		document.getElementById('backup-name').value = target?.name || '';
		document.getElementById('backup-interval').value = target?.interval || 360;
		document.getElementById('backup-enabled').checked = target ? target.enabled : true;
		document.getElementById('backup-endpoint').value = config.endpoint || '';
		document.getElementById('backup-region').value = config.region || '';
		document.getElementById('backup-bucket').value = config.bucket || '';
		document.getElementById('backup-prefix').value = config.prefix || '';
		document.getElementById('backup-access-key').value = config.accessKeyID || '';
		document.getElementById('backup-now').disabled = !target;
		document.getElementById('backup-restore').disabled = !target;

		this._updateSecretPlaceholder(target);
		this._updateStatus(target);
	},

	// Never show the secret -- only whether one is saved
	async _updateSecretPlaceholder(target) {
		let input = document.getElementById('backup-secret-key');
		input.value = '';
		let saved = target && await Zotero.Backup.Providers.getSecret(target.id);
		document.l10n.setAttributes(input, saved ? 'preferences-backup-secret-saved' : 'preferences-backup-secret-empty');
	},

	async save() {
		let name = document.getElementById('backup-name').value.trim();
		let interval = parseInt(document.getElementById('backup-interval').value);
		let enabled = document.getElementById('backup-enabled').checked;
		let secret = document.getElementById('backup-secret-key').value;
		let config = {
			endpoint: document.getElementById('backup-endpoint').value.trim(),
			region: document.getElementById('backup-region').value.trim(),
			bucket: document.getElementById('backup-bucket').value.trim(),
			prefix: document.getElementById('backup-prefix').value.trim(),
			accessKeyID: document.getElementById('backup-access-key').value.trim()
		};

		// Required fields -- prefix can be empty
		if (!name || !(interval >= 5) || !config.endpoint || !config.region || !config.bucket
				|| !config.accessKeyID || (this._adding && !secret)) {
			this._showStatus('preferences-backup-status-incomplete');
			return;
		}

		if (this._adding) {
			// addTarget() writes the pref, so the observer refreshes the menu -- stop adding first
			this._adding = false;
			let target = Zotero.Backup.addTarget('s3', name, interval, config);
			this._targetID = target.id;

			// Secret is keyed by the id, so it can only be saved after the target exists
			await Zotero.Backup.Providers.setSecret(target.id, secret);

			if (!enabled) {
				this._updateTarget(target.id, { enabled });
			}
		}
		else {
			this._updateTarget(this._targetID, { name, interval, enabled, config });
			// Empty means keep the saved secret
			if (secret) {
				await Zotero.Backup.Providers.setSecret(this._targetID, secret);
			}
		}

		this._refreshMenu();
	},

	// Merge fields into one target and write the list back
	_updateTarget(targetID, fields) {
		let targets = Zotero.Backup.getTargets();
		let target = targets.find(t => t.id == targetID);
		if (target) {
			Object.assign(target, fields);
			Zotero.Backup.setTargets(targets);
		}
	},

	async removeTarget() {
		let target = this._getTarget();
		if (!target) {
			return;
		}

		let [title, text] = await document.l10n.formatValues([
			{ id: 'preferences-backup-confirm-remove-title' },
			{ id: 'preferences-backup-confirm-remove', args: { name: target.name } }
		]);
		if (!Services.prompt.confirm(window, title, text)) {
			return;
		}

		await Zotero.Backup.removeTarget(target.id);
		this._refreshMenu();
	},

	async backUpNow() {
		let target = this._getTarget();
		if (!target) {
			return;
		}

		let button = document.getElementById('backup-now');
		button.disabled = true;
		this._showStatus('preferences-backup-status-running');
		try {
			await Zotero.Backup.run(target.id);
		}
		catch (e) {
			// Already saved as lastError -- _updateStatus() shows it
			Zotero.logError(e);
		}
		finally {
			button.disabled = false;
			await this._updateStatus(target);
		}
	},

	// Restore the selected target's backup -- Zotero restarts when it's done
	async restore() {
		let target = this._getTarget();
		if (!target) {
			return;
		}

		let [title, text] = await document.l10n.formatValues([
			{ id: 'preferences-backup-confirm-restore-title' },
			{ id: 'preferences-backup-confirm-restore', args: { name: target.name } }
		]);
		if (!Services.prompt.confirm(window, title, text)) {
			return;
		}

		// No backups or second restore while this runs
		let buttons = ['backup-now', 'backup-restore'].map(id => document.getElementById(id));
		for (let button of buttons) {
			button.disabled = true;
		}
		this._showStatus('preferences-backup-status-restoring');
		try {
			await Zotero.Backup.restore(target.id);
		}
		catch (e) {
			// Nothing was swapped in -- local library is unchanged
			Zotero.logError(e);
			this._showStatus('preferences-backup-status-restore-error', { error: e.message });
		}
		finally {
			for (let button of buttons) {
				button.disabled = false;
			}
		}
	},

	// Last success or error from the target's state file
	async _updateStatus(target) {
		if (!target) {
			this._showStatus(null);
			return;
		}
		if (Zotero.Backup._running.has(target.id)) {
			this._showStatus('preferences-backup-status-running');
			return;
		}

		let state = await Zotero.Backup._loadState(target);
		if (state.lastError) {
			this._showStatus('preferences-backup-status-error', { error: state.lastError });
		}
		else if (state.lastSuccess) {
			this._showStatus('preferences-backup-status-success', {
				date: new Date(state.lastSuccess * 1000).toLocaleString(),
				uploaded: state.stats?.uploaded || 0
			});
		}
		else {
			this._showStatus('preferences-backup-status-never');
		}
	},

	_showStatus(l10nID, args) {
		let status = document.getElementById('backup-status');
		if (!l10nID) {
			status.removeAttribute('data-l10n-id');
			status.textContent = '';
			return;
		}
		document.l10n.setAttributes(status, l10nID, args);
	}
};

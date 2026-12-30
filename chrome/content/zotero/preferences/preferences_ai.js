"use strict";

Zotero_Preferences.AI = {
	async init() {
		this._buildKeyRows();
		this._refreshModels();
		await this._updateKeyPlaceholders();

		// Suggestions are a nicety -- the pane works without them (offline, custom endpoint)
		this._loadModelSuggestions().catch(e => Zotero.debug('AI: could not load model list: ' + e));
	},

	// ----------------------------
	// API Keys
	// ----------------------------

	_buildKeyRows() {
		let container = document.getElementById('ai-keys');
		for (let service of Zotero.AI.Connections.SERVICES) {
			// The LLM key has its own row in the first section
			if (service.category == 'llm') {
				continue;
			}

			let row = document.createXULElement('hbox');
			row.setAttribute('align', 'center');

			let label = document.createXULElement('label');
			label.className = 'ai-label';
			label.setAttribute('value', service.label);
			label.setAttribute('control', 'ai-key-' + service.id);

			let input = document.createElementNS('http://www.w3.org/1999/xhtml', 'input');
			input.id = 'ai-key-' + service.id;
			input.type = 'password';
			input.style.flex = '1';

			let save = document.createXULElement('button');
			document.l10n.setAttributes(save, 'preferences-ai-key-save');
			save.addEventListener('command', () => this.saveKey(service.id));

			let remove = document.createXULElement('button');
			document.l10n.setAttributes(remove, 'preferences-ai-key-remove');
			remove.addEventListener('command', () => this.removeKey(service.id));

			row.append(label, input, save, remove);
			container.append(row);
		}
	},

	async _updateKeyPlaceholders() {
		for (let service of Zotero.AI.Connections.SERVICES) {
			await this._updateKeyPlaceholder(service);
		}
	},

	// Never show a key -- only whether one is saved
	async _updateKeyPlaceholder(service) {
		let input = document.getElementById('ai-key-' + service.id);
		input.value = '';
		if (await Zotero.AI.Connections.getKey(service.id)) {
			document.l10n.setAttributes(input, 'preferences-ai-key-saved');
		}
		else {
			document.l10n.setAttributes(input, 'preferences-ai-key-empty', {
				optional: service.keyRequired ? 'no' : 'yes'
			});
		}
	},

	async saveKey(serviceID) {
		let key = document.getElementById('ai-key-' + serviceID).value.trim();
		// Empty means keep the saved key
		if (!key) {
			return;
		}
		await Zotero.AI.Connections.setKey(serviceID, key);
		await this._updateKeyPlaceholder(Zotero.AI.Connections.getService(serviceID));
	},

	async removeKey(serviceID) {
		await Zotero.AI.Connections.removeKey(serviceID);
		await this._updateKeyPlaceholder(Zotero.AI.Connections.getService(serviceID));
	},

	async testLLMKey() {
		// Test a key that's typed but not saved yet, otherwise the saved one
		let key = document.getElementById('ai-key-llm').value.trim()
			|| await Zotero.AI.Connections.getKey('llm');
		if (!key) {
			this._showStatus('preferences-ai-key-missing');
			return;
		}

		let button = document.getElementById('ai-test-key');
		button.disabled = true;
		this._showStatus('preferences-ai-key-testing');
		try {
			await Zotero.AI.Connections.testLLMKey(key);
			this._showStatus('preferences-ai-key-valid');
		}
		catch (e) {
			this._showStatus('preferences-ai-key-invalid', { error: e.status ? `HTTP ${e.status}` : e.message });
		}
		finally {
			button.disabled = false;
		}
	},

	// ----------------------------
	// Models
	// ----------------------------

	_refreshModels() {
		let models = Zotero.AI.Connections.getAllowedModels();

		let list = document.getElementById('ai-models-list');
		list.replaceChildren();
		for (let id of models) {
			let item = document.createXULElement('richlistitem');
			item.setAttribute('value', id);
			let label = document.createXULElement('label');
			label.setAttribute('value', id);
			item.append(label);
			list.append(item);
		}
		document.getElementById('ai-model-remove').disabled = true;

		// Default must be one of the allowed models
		let menu = document.getElementById('ai-default-model');
		menu.removeAllItems();
		for (let id of models) {
			menu.appendItem(id, id);
		}
		let current = Zotero.Prefs.get('ai.model');
		if (!models.includes(current)) {
			current = models[0] || '';
			Zotero.Prefs.set('ai.model', current);
		}
		menu.value = current;
		menu.disabled = !models.length;
	},

	async _loadModelSuggestions() {
		let models = await Zotero.AI.Connections.fetchModels();
		let datalist = document.getElementById('ai-model-suggestions');
		datalist.replaceChildren(...models.map((m) => {
			let option = document.createElementNS('http://www.w3.org/1999/xhtml', 'option');
			option.value = m.id;
			option.label = m.name;
			return option;
		}));
	},

	addModel() {
		let input = document.getElementById('ai-model-add');
		let id = input.value.trim();
		let models = Zotero.AI.Connections.getAllowedModels();
		if (!id || models.includes(id)) {
			return;
		}
		Zotero.AI.Connections.setAllowedModels([...models, id]);
		input.value = '';
		this._refreshModels();
	},

	removeModel() {
		let item = document.getElementById('ai-models-list').selectedItem;
		if (!item) {
			return;
		}
		let id = item.getAttribute('value');
		Zotero.AI.Connections.setAllowedModels(Zotero.AI.Connections.getAllowedModels().filter(m => m != id));
		this._refreshModels();
	},

	onModelSelect() {
		document.getElementById('ai-model-remove').disabled = !document.getElementById('ai-models-list').selectedItem;
	},

	onDefaultModelSelect() {
		Zotero.Prefs.set('ai.model', document.getElementById('ai-default-model').value);
	},

	_showStatus(l10nID, args) {
		document.l10n.setAttributes(document.getElementById('ai-llm-status'), l10nID, args);
	}
};

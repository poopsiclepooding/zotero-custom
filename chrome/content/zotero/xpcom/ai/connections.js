Zotero.AI.Connections = new (class {
	// ----------------------------
	// Service Catalog
	// ----------------------------
	//
	// Every outside service the assistant can talk to. The settings pane builds its key rows from this.
	//   category     -- 'llm' | 'webSearch' | 'paperSearch' | 'scraper'
	//   keyRequired  -- false: works without a key, a key only raises rate limits
	SERVICES = [
		{ id: 'llm', category: 'llm', label: 'Model provider', keyRequired: true },
		{ id: 'serper', category: 'webSearch', label: 'Serper', keyRequired: true },
		{ id: 'tavily', category: 'webSearch', label: 'Tavily', keyRequired: true },
		{ id: 'exa', category: 'webSearch', label: 'Exa', keyRequired: true },
		{ id: 'openalex', category: 'paperSearch', label: 'OpenAlex', keyRequired: false },
		{ id: 'semanticScholar', category: 'paperSearch', label: 'Semantic Scholar', keyRequired: false },
		{ id: 'jina', category: 'scraper', label: 'Jina Reader', keyRequired: false },
		{ id: 'zenrows', category: 'scraper', label: 'ZenRows', keyRequired: true }
	];

	_LOGIN_ORIGIN = 'chrome://zotero';

	_LOGIN_REALM = 'Zotero AI (encrypted)';

	getService(id) {
		return this.SERVICES.find(s => s.id == id) || null;
	}

	// ----------------------------
	// API Keys
	// ----------------------------
	//
	// Same storage as backup secrets: login manager entry (username = service id),
	// password encrypted with the OS key store so it's never plaintext on disk

	async getKey(serviceID) {
		let logins = await Services.logins.searchLoginsAsync({
			origin: this._LOGIN_ORIGIN,
			httpRealm: this._LOGIN_REALM
		});
		let login = logins.find(l => l.username == serviceID);
		return login ? Zotero.OSKeyStore.decrypt(login.password) : null;
	}

	async setKey(serviceID, key) {
		let encrypted = await Zotero.OSKeyStore.encrypt(key);
		await this.removeKey(serviceID);

		let nsLoginInfo = new Components.Constructor(
			'@mozilla.org/login-manager/loginInfo;1',
			Components.interfaces.nsILoginInfo,
			'init'
		);
		let loginInfo = new nsLoginInfo(this._LOGIN_ORIGIN, null, this._LOGIN_REALM, serviceID, encrypted, '', '');
		await Services.logins.addLoginAsync(loginInfo);
	}

	async removeKey(serviceID) {
		let logins = await Services.logins.searchLoginsAsync({
			origin: this._LOGIN_ORIGIN,
			httpRealm: this._LOGIN_REALM
		});
		for (let login of logins) {
			if (login.username == serviceID) {
				await Services.logins.removeLoginAsync(login);
			}
		}
	}

	// ----------------------------
	// Models
	// ----------------------------

	// Model IDs the user allowed -- the chat's model picker shows only these
	getAllowedModels() {
		try {
			return JSON.parse(Zotero.Prefs.get('ai.models.allowed')) || [];
		}
		catch {
			return [];
		}
	}

	setAllowedModels(models) {
		Zotero.Prefs.set('ai.models.allowed', JSON.stringify(models));
	}

	// Provider's model list, for suggestions. OpenRouter marks tool support in supported_parameters;
	// other OpenAI-compatible servers don't send it, so keep everything from them
	async fetchModels() {
		let xhr = await Zotero.HTTP.request('GET', Zotero.Prefs.get('ai.baseURL') + '/models', {
			responseType: 'json',
			timeout: 30000
		});
		return (xhr.response.data || [])
			.filter(m => !m.supported_parameters || m.supported_parameters.includes('tools'))
			.map(m => ({ id: m.id, name: m.name || m.id }));
	}

	// Throws if the key is rejected. OpenRouter's /models is public, so it has to use /key to check auth
	async testLLMKey(key) {
		let baseURL = Zotero.Prefs.get('ai.baseURL');
		let path = baseURL.includes('openrouter.ai') ? '/key' : '/models';
		await Zotero.HTTP.request('GET', baseURL + path, {
			headers: { Authorization: 'Bearer ' + key },
			timeout: 30000
		});
	}
})();

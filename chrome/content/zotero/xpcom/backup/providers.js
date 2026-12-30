Zotero.Backup.Provider = class {
	constructor(target, secret) {
		this.target = target;
		this.config = target.config || {};
		this.secret = secret;
	}

	// Check the connection and credentials
	async test() {
		throw new Error(`${this.constructor.name}.test() not implemented`);
	}

	// Upload a local file at path to key
	async put(_key, _path) {
		throw new Error(`${this.constructor.name}.put() not implemented`);
	}

	// Download key to the local file at path
	async get(_key, _path) {
		throw new Error(`${this.constructor.name}.get() not implemented`);
	}

	// Update key's content with the string
	async putString(_key, _string) {
		throw new Error(`${this.constructor.name}.putString() not implemented`);
	}

	// Get key's content
	async getString(_key) {
		throw new Error(`${this.constructor.name}.getString() not implemented`);
	}

	// List all keys starting with prefix
	async list(_prefix) {
		throw new Error(`${this.constructor.name}.list() not implemented`);
	}

	// Delete key
	async delete(_key) {
		throw new Error(`${this.constructor.name}.delete() not implemented`);
	}

	// Used to cancel any downloads/uploads in progress
	cancel() {}
};

Zotero.Backup.Providers = new (class {
	_LOGIN_ORIGIN = 'chrome://zotero';

	_LOGIN_REALM = 'Zotero Backup (encrypted)';

	_types = new Map();

	// Each Provider file registers itself
	register(type, cls) {
		this._types.set(type, cls);
	}

	// Make the provider for a target with its saved secret
	async create(target) {
		let cls = this._types.get(target.type);
		if (!cls) {
			throw new Error(`Unknown backup storage type '${target.type}'`);
		}

		let secret = await this.getSecret(target.id);
		if (!secret) {
			throw new Error(`No secret saved for backup target '${target.name}'`);
		}

		return new cls(target, secret);
	}

	async getSecret(targetID) {
		// Search the login manager for targetID
		let logins = await Services.logins.searchLoginsAsync({
			origin: this._LOGIN_ORIGIN,
			httpRealm: this._LOGIN_REALM
		});

		let password = null;
		for (let login of logins) {
			if (login.username == targetID) {
				password = login.password;
			}
		}

		// Decrypt the secret if encrypted
		let secret = password && await Zotero.OSKeyStore.decrypt(password);

		return secret;
	}

	async setSecret(targetID, secret) {
		// Encrpyt the secret added
		let encrypted = await Zotero.OSKeyStore.encrypt(secret);

		// Remove any prev secret
		await this.removeSecret(targetID);

		let nsLoginInfo = new Components.Constructor(
			'@mozilla.org/login-manager/loginInfo;1',
			Components.interfaces.nsILoginInfo,
			'init'
		);
		let loginInfo = new nsLoginInfo(this._LOGIN_ORIGIN, null, this._LOGIN_REALM, targetID, encrypted, '', '');
		await Services.logins.addLoginAsync(loginInfo);
	}

	async removeSecret(targetID) {
		// Search the login manager for targetID
		let logins = await Services.logins.searchLoginsAsync({
			origin: this._LOGIN_ORIGIN,
			httpRealm: this._LOGIN_REALM
		});

		for (let login of logins) {
			if (login.username == targetID) {
				await Services.logins.removeLoginAsync(login);
			}
		}
	}
})();

Zotero.UIThemes = new (class {
	// [{ id, base }], generated at build time by js-build/themes.js
	_themes = [];

	// Color scheme pref values for each base
	_BASE_VALUES = { dark: 0, light: 1 };

	// No color scheme saved
	_NOTHING_SAVED = -1;

	async init() {
		Zotero.debug('UIThemes:init');

		try {
			// Load the themes manifest
			try {
				let themesJSON = await Zotero.File.getResourceAsync('chrome://zotero/content/themes.json');
				this._themes = JSON.parse(themesJSON);
				if (!Array.isArray(this._themes)) {
					Zotero.logError(new Error('themes.json does not contain an array'));
					this._themes = [];
				}
			}
			catch (e) {
				Zotero.logError(e);
				this._themes = [];
			}

			// Add a hook to listen to new windows and apply theme
			Services.ww.registerNotification({
				observe: (subject, topic) => {
					if (topic !== 'domwindowopened') {
						return;
					}
					subject.addEventListener('DOMContentLoaded', () => {
						this._applyToWindow(subject);
					}, { once: true });
				}
			});

			// Register observer for uiTheme changes
			Zotero.Prefs.registerObserver('uiTheme', () => this._apply());

			// Apply theme to already opened windows
			this._apply();
		}
		catch (e) {
			Zotero.logError(e);
		}
	}

	// Apply base, then theme all windows
	_apply() {
		this._applyBase();
		this._applyToAllWindows();
		Zotero.debug(`UIThemes: applied ${this._getActiveTheme()?.id ?? 'default'}`);
	}

	_applyToAllWindows() {
		for (let win of Services.wm.getEnumerator(null)) {
			this._applyToWindow(win);
		}
	}

	_applyToWindow(win) {
		let element = win.document?.documentElement;
		if (!element) {
			return;
		}
		let activeTheme = this._getActiveTheme();
		if (activeTheme) {
			element.setAttribute('zoteroTheme', activeTheme.id);
		}
		else {
			element.removeAttribute('zoteroTheme');
		}
	}

	// Force the theme's base, restore user's color scheme on Default
	_applyBase() {
		let activeTheme = this._getActiveTheme();
		let savedColorScheme = Zotero.Prefs.get('uiTheme.savedColorScheme');

		if (activeTheme) {
			// Save user's color scheme only when leaving Default
			if (savedColorScheme === this._NOTHING_SAVED) {
				let current = Zotero.Prefs.get('browser.theme.toolbar-theme', true) ?? 2;
				Zotero.Prefs.set('uiTheme.savedColorScheme', current);
			}
			Zotero.Prefs.set('browser.theme.toolbar-theme', this._BASE_VALUES[activeTheme.base], true);
		}
		else if (savedColorScheme !== this._NOTHING_SAVED) {
			Zotero.Prefs.set('browser.theme.toolbar-theme', savedColorScheme, true);
			Zotero.Prefs.set('uiTheme.savedColorScheme', this._NOTHING_SAVED);
		}
	}

	getThemes() {
		return [...this._themes];
	}

	_getActiveTheme() {
		let setTheme = Zotero.Prefs.get('uiTheme');
		return this._themes.find(theme => theme.id === setTheme) || null;
	}
});

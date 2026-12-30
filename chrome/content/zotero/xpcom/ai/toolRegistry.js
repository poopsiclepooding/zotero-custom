Zotero.AI.ToolRegister = new (class {
	// ----------------------------
	// Tool Data Model
	// ----------------------------
	//
	//   {
	//       name: 'create_note',                 // [a-zA-Z0-9_-], max 64 -- the API rejects anything else
	//       description: 'Create a child note under an item',
	//       toolsets: ['write'],                 // tags a profile picks tools by: 'library' | 'read' | 'write' | 'web' ...
	//       schema: { type: 'object', properties: {...}, required: [...] },  // JSON Schema for the arguments
	//       permission: 'read',                  // 'read' runs at once | 'write' | 'network' ask first | 'destructive' always asks
	//       check: async () => true,             // optional -- false hides the tool (no API key, no provider chosen)
	//       handler: async (args, ctx) => jsonSerializable
	//   }
	//
	// ctx comes from the agent, never from the model: { agent, signal, sources, ... }
	// Handlers report a failure by returning toolError(...) or by throwing -- dispatchTool() turns both
	// into a result the model can read and correct itself from

	PERMISSIONS = ['read', 'write', 'network', 'destructive'];

	// Maps tool name -> tool object. Kept as registered, not copied: tools can be class instances whose
	// handler lives on the prototype, which a spread would drop
	_tools = new Map();

	// ----------------------------
	// Registration
	// ----------------------------

	register(tool) {
		let problem = this._validate(tool);
		if (problem) {
			Zotero.logError(`AI: tool ${tool?.name} not registered -- ${problem}`);
			return;
		}
		this._tools.set(tool.name, tool);
	}

	// Returns what's wrong with a tool definition, or null if it's fine
	_validate(tool) {
		if (!tool || typeof tool.name != 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(tool.name)) {
			return 'name must be 1-64 letters, digits, _ or -';
		}
		if (this._tools.has(tool.name)) {
			return 'duplicate name';
		}
		if (typeof tool.description != 'string' || !tool.description) {
			return 'description is required';
		}
		if (!tool.schema || tool.schema.type != 'object') {
			return 'schema must be a JSON Schema object with type "object"';
		}
		if (typeof tool.handler != 'function') {
			return 'handler must be a function';
		}
		if (tool.permission && !this.PERMISSIONS.includes(tool.permission)) {
			return `permission must be one of ${this.PERMISSIONS.join(', ')}`;
		}
		if (tool.toolsets && !Array.isArray(tool.toolsets)) {
			return 'toolsets must be an array';
		}
		return null;
	}

	// ----------------------------
	// Lookup
	// ----------------------------

	get(name) {
		return this._tools.get(name) || null;
	}

	// Names of every tool tagged with any of the toolsets
	namesFromToolsets(toolsets) {
		let names = new Set();
		for (let tool of this._tools.values()) {
			if ((tool.toolsets || []).some(t => toolsets.includes(t))) {
				names.add(tool.name);
			}
		}
		return names;
	}

	// A failing check hides the tool instead of breaking the whole request
	async isAvailable(tool) {
		if (!tool.check) {
			return true;
		}
		try {
			return !!await tool.check();
		}
		catch (e) {
			Zotero.logError(e);
			return false;
		}
	}

	// Available tools among names in the OpenAI/OpenRouter `tools` format. Sorted so the request
	// prefix stays the same across steps and prompt caching keeps hitting
	async definitions(names) {
		let out = [];
		for (let name of [...names].sort()) {
			let tool = this._tools.get(name);
			if (!tool) {
				Zotero.debug(`AI: tool ${name} is not registered`);
				continue;
			}
			if (await this.isAvailable(tool)) {
				out.push({
					type: 'function',
					function: { name: tool.name, description: tool.description, parameters: tool.schema }
				});
			}
		}
		return out;
	}

	// ----------------------------
	// Dispatch
	// ----------------------------
	//
	// Runs one tool call from the model. Never throws except for an abort (Stop must end the run,
	// not become a tool result). Approval happens in the agent before this is called.
	// Returns { content, result, ok }:
	//   content -- string for the tool message, truncated if too long
	//   result  -- the handler's raw return value, for the UI's tool card
	//   ok      -- false if the call failed, for the UI and logging
	async dispatchTool(name, rawArgs, ctx = {}, allowed = null) {
		let tool = this._tools.get(name);
		if (!tool || (allowed && !allowed.has(name))) {
			let available = [...(allowed || this._tools.keys())].sort().join(', ');
			return this._fail(`Unknown tool ${name}. Available: ${available}.`);
		}

		let args = rawArgs;
		if (typeof rawArgs == 'string') {
			try {
				args = JSON.parse(rawArgs || '{}');
			}
			catch {
				return this._fail(`Arguments for ${name} are not valid JSON. Send a JSON object.`);
			}
		}
		if (!args || typeof args != 'object' || Array.isArray(args)) {
			return this._fail(`Arguments for ${name} must be a JSON object.`);
		}

		let missing = (tool.schema.required || []).filter(k => args[k] === undefined || args[k] === null || args[k] === '');
		if (missing.length) {
			return this._fail(`Missing required argument${missing.length > 1 ? 's' : ''} for ${name}: ${missing.join(', ')}.`);
		}

		// Settings can change mid-conversation
		if (!await this.isAvailable(tool)) {
			return this._fail(`${name} isn't set up. Tell the user to configure it in Settings → AI Assistant.`);
		}

		let result;
		try {
			// Called as a method so class-based tools keep `this`
			result = await tool.handler(args, ctx);
		}
		catch (e) {
			if (e?.name == 'AbortError') {
				throw e;
			}
			Zotero.logError(e);
			result = this.toolError(`${name} failed: ${e?.message || e}`);
		}

		// Backstop only -- tools should page or cap their own output well below this
		const MAX_RESULT_CHARS = 50000;
		let content = typeof result == 'string' ? result : JSON.stringify(result ?? null);
		if (content.length > MAX_RESULT_CHARS) {
			content = content.slice(0, MAX_RESULT_CHARS) + '\n[truncated -- ask for a smaller range or fewer results]';
		}

		let ok = !(result && typeof result == 'object' && ('error' in result || result.success === false));
		return { content, result, ok };
	}

	// ----------------------------
	// Results
	// ----------------------------

	toolError(message, extra = {}) {
		return { error: String(message), ...extra };
	}

	_fail(message) {
		let result = this.toolError(message);
		return { content: JSON.stringify(result), result, ok: false };
	}
})();

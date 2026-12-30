// ----------------------------
// Agent Profiles
// ----------------------------

Zotero.AI.Agents = new (class {
	_agents = new Map();

	register({ id, name, skills = [], toolset = [], limits = {}, buildContext = async () => '' }) {
		if (this._agents.has(id)) {
			Zotero.logError(`Duplicate agent profile ${id}, skipping...`);
			return;
		}

        // Set the limits based on steps and costs
		let { maxSteps = null, maxCost = null } = limits;
		if (maxSteps === null && maxCost === null) {
			maxSteps = 30;
		}

        // Register the agent
		this._agents.set(id, { id, name, skills, toolset, limits: { maxSteps, maxCost }, buildContext });
	}

	get(id) {
		let agent = this._agents.get(id);
		if (!agent) {
			throw new Error(`Unknown agent ${id}`);
		}
		return agent;
	}
})();


// ----------------------------
// Agent
// ----------------------------

Zotero.AI.Agent = class {

	// Old messages sent with each request
	MAX_HISTORY_MESSAGES = 30;
	// Old tool results are cut to this
	MAX_HISTORY_TOOL_CHARS = 20000;
	// Rounds left when the agent is told to wrap up
	ROUNDS_LEFT_WARNING = 5;

	constructor(agentID, { onApproval = null } = {}) {
		this.agent = Zotero.AI.Agents.get(agentID);

		// Stores this chat's history, without the system prompt
		this.history = [];

		// Asks the user before non read tools, returns 'allow' | 'always' | 'deny'
		this._onApproval = onApproval;
		this._alwaysAllow = new Set();

		// Load the agent's system prompt from agents/ on first run and cache it
		this._system = null;
	}

	async _loadSystemPrompt() {
		// Read agents/<agentID>.md once, throws if the file is missing
		if (this._system === null) {
			this._system = await Zotero.File.getResourceAsync(
				`chrome://zotero/content/xpcom/ai/agents/${this.agent.id}.md`
			);
		}
		return this._system;
	}

	// ----------------------------
	// Model Call
	// ----------------------------

	async* _callLLMClient(messages, tools, signal) {
		let content = '';
		let toolCalls = [];
		let cost = 0;

		// Consume the stream and yield text chunks to the chat pane
		// Tool call name and arguments come in pieces, put together by index
		try {
			for await (let { delta, usage } of Zotero.AI.LLMClient.chat({
				messages,
				tools: tools.length ? tools : undefined,
				signal
			})) {
				if (usage) {
					cost += usage.cost || 0;
				}
				if (delta?.content) {
					content += delta.content;
					yield { type: 'text', text: delta.content };
				}
				for (let piece of delta?.tool_calls || []) {
					let call = toolCalls[piece.index ?? 0] ||= { id: '', type: 'function', function: { name: '', arguments: '' } };
					if (piece.id) {
						call.id = piece.id;
					}
					call.function.name += piece.function?.name || '';
					call.function.arguments += piece.function?.arguments || '';
				}
			}
		}
		catch (e) {
			// Keep what the user already saw so the next message can continue from it, unrun tool calls are dropped
			if (e?.name == 'AbortError' && content) {
				this.history.push({ role: 'assistant', content });
			}
			throw e;
		}

		// Drop gaps and give an id to calls without one, so their results match
		toolCalls = toolCalls.filter(Boolean);
		for (let call of toolCalls) {
			call.id ||= 'call_' + Zotero.Utilities.randomString(8);
		}

		// Neither text nor tool call is an error
		if (!content && !toolCalls.length) {
			throw new Error('The model sent an empty response');
		}

		// Add to history
		let message = { role: 'assistant', content: content || null };
		if (toolCalls.length) {
			message.tool_calls = toolCalls; // eslint-disable-line camelcase
		}
		this.history.push(message);

		return { toolCalls, cost };
	}

	// ----------------------------
	// Tool Calls
	// ----------------------------

	async* _callTools(toolCalls, allowed, signal) {
		for (let [i, call] of toolCalls.entries()) {
			yield { type: 'tool_start', id: call.id, name: call.function.name, args: call.function.arguments };

			let output;
			try {
				output = await this._executeToolCall(call, allowed, signal);
			}
			catch (e) {
				// Every tool call needs a result, else the API rejects the next request
				for (let rest of toolCalls.slice(i)) {
					this.history.push({ role: 'tool', tool_call_id: rest.id, content: 'Tool call cancelled before it finished.' }); // eslint-disable-line camelcase
				}
				throw e;
			}

			this.history.push({ role: 'tool', tool_call_id: call.id, content: output.content }); // eslint-disable-line camelcase
			yield { type: 'tool_end', id: call.id, name: call.function.name, result: output.result, ok: output.ok };
		}
	}

	async _executeToolCall(call, allowed, signal) {
		let name = call.function.name;
		let args = call.function.arguments;
		let tool = Zotero.AI.ToolRegister.get(name);
		let permission = tool?.permission || 'read';

		// Ask before tools that change the library or go online
		// Unknown tools skip this, dispatchTool tells the model
		if (tool && allowed.has(name) && permission != 'read' && !this._alwaysAllow.has(name)) {
			let answer = this._onApproval ? await this._onApproval({ name, args, permission }) : 'deny';

			// Destructive tools ask every time
			if (answer == 'always' && permission != 'destructive') {
				this._alwaysAllow.add(name);
			}
			if (answer != 'allow' && answer != 'always') {
				let result = Zotero.AI.ToolRegister.toolError('The user declined this action.');
				return { content: JSON.stringify(result), result, ok: false };
			}
		}

		return Zotero.AI.ToolRegister.dispatchTool(name, args, { agent: this, signal }, allowed);
	}

	// ----------------------------
	// Main Loop
	// ----------------------------

	// Run one user message till the model answers. Yields events for the chat pane:
	//   { type: 'text', text }
	//   { type: 'tool_start', id, name, args }
	//   { type: 'tool_end', id, name, result, ok }
	//   { type: 'done', cost }
	// Throws if the model fails, a limit is hit or signal aborts
	async* run(text, sessionID = null, { signal } = {}) {
		let { maxSteps, maxCost } = this.agent.limits;

		// Load the agent's system prompt
		let system = await this._loadSystemPrompt();

		// Get the agent's tools
		let allowed = Zotero.AI.ToolRegister.namesFromToolsets(this.agent.toolset);
		let tools = await Zotero.AI.ToolRegister.definitions(allowed);

		// Older turns, starting at a user message so no turn is sent half
		let history = this.history.slice(-this.MAX_HISTORY_MESSAGES);
		let firstUser = history.findIndex(m => m.role == 'user');
		history = (firstUser == -1 ? [] : history.slice(firstUser)).map((m) => {
			if (m.role == 'tool' && m.content.length > this.MAX_HISTORY_TOOL_CHARS) {
				return { ...m, content: m.content.slice(0, this.MAX_HISTORY_TOOL_CHARS) + '\n[truncated]' };
			}
			return m;
		});

		// Add the user message with the current context
		let context = await this.agent.buildContext(this);
		this.history.push({ role: 'user', content: context ? `${text}\n\n<context>\n${context}\n</context>` : text });
		let turnStart = this.history.length - 1;

		let cost = 0;
		// No step limit means only the cost limit stops the loop
		let stepLimit = maxSteps ?? Infinity;
		for (let step = 0; step < stepLimit; step++) {
			// Check cost before every model call
			if (maxCost !== null && cost >= maxCost) {
				throw new Error(`Stopped at the cost limit ($${maxCost})`);
			}

			// Call the model with system prompt, older turns and this turn so far
			let messages = [{ role: 'system', content: system }, ...history, ...this.history.slice(turnStart)];
			let reply = yield* this._callLLMClient(messages, tools, signal);
			cost += reply.cost;

			// No tool calls means agent turn finished
			if (!reply.toolCalls.length) {
				yield { type: 'done', cost };
				return;
			}

			// Make the tool calls
			yield* this._callTools(reply.toolCalls, allowed, signal);

			// Running out saves nothing, so warn once while there's still room to finish
			if (maxSteps !== null && maxSteps - step - 1 == this.ROUNDS_LEFT_WARNING) {
				this.history[this.history.length - 1].content
					+= `\n\n[Only ${this.ROUNDS_LEFT_WARNING} tool rounds left. Stop researching and finish your answer now.]`;
			}
		}

		throw new Error(`Stopped after ${maxSteps} steps`);
	}
};

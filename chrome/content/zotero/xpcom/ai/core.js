// Namespace for the AI assistant and does initialization
Zotero.AI = {

	// Separator between each entry the agent adds to a memory file
	MEMORY_SEPARATOR: '\n§\n',

	// Initial contents for each memory file
	MEMORY_FILES: {
		'USER.md': [
			'# USER PROFILE',
			'',
			'Who the user is and how they like to work. Keep entries short, one fact per entry.',
			'',
			'## Save',
			'- Name, role, research field, and career stage',
			'- Research interests and current topics',
			'- Preferred citation style and note-taking habits',
			'- Communication preferences (concise or detailed, format, language)',
			'- Workflow habits (how they read, annotate, and organize sources)',
			'- Expertise level in their field and with Zotero',
			'- Pet peeves and corrections to how the assistant behaves',
			'',
			'## Don\'t save',
			'- Anything about the library itself (that belongs in MEMORY.md)',
			'- One-off requests or session-specific context',
			'',
			'Entries are below, each separated by a line containing only §.',
			''
		].join('\n'),
		'MEMORY.md': [
			'# MEMORY (your personal notes)',
			'',
			'Your notes about this Zotero library and what you have learned working in it. Keep entries short, one fact per entry.',
			'',
			'## Save',
			'- Library conventions: collection structure, tagging scheme, naming patterns',
			'- Ongoing projects (papers, theses, reviews) and the collections or items they use',
			'- Key items the user returns to often',
			'- Decisions made and tasks completed, as brief diary entries',
			'- Quirks and workarounds that worked (search approaches, metadata fixes)',
			'- Explicit "remember this" requests from the user',
			'',
			'## Don\'t save',
			'- Item metadata, full text, or annotations that can be looked up in the library',
			'- Raw dumps (long abstracts, full notes, tables, logs)',
			'- Trivial or obvious information',
			'- One-off or session-specific context',
			'- Facts about the user (those belong in USER.md)',
			'',
			'Entries are below, each separated by a line containing only §.',
			''
		].join('\n')
	},

	// Read each time, so the setting is current
	get enabled() {
			return Zotero.Prefs.get('ai.enabled');
	},

	async init() {
		// Check if AI enabled
		if (!this.enabled) {
			return;
		}

		// Make the neccessary tables for Agents
		await Zotero.DB.executeTransaction(async () => {
			// One row per session
			await Zotero.DB.queryAsync(`CREATE TABLE IF NOT EXISTS aiSessions (
				sessionID TEXT PRIMARY KEY,
				agentID TEXT NOT NULL,
				title TEXT,
				metaData JSONB,
				dateAdded INT NOT NULL,
				dateModified INT NOT NULL
				)`
			);
			await Zotero.DB.queryAsync(`CREATE INDEX IF NOT EXISTS aiSessions_dateModified ON aiSessions(dateModified)`);

			// One row per chat message
			await Zotero.DB.queryAsync(`CREATE TABLE IF NOT EXISTS aiMessages (
				sessionID TEXT NOT NULL,
				seq	INT NOT NULL,
				role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'tool')),
				content TEXT,
				PRIMARY KEY (sessionID, seq),
				FOREIGN KEY (sessionID) REFERENCES aiSessions(sessionID) ON DELETE CASCADE
				)`
			);
		});

		// Make the folders for agent memory files if don't exists
		this.memoryDir = PathUtils.join(Zotero.DataDirectory.dir, 'ai', 'memory');
		await IOUtils.makeDirectory(this.memoryDir, {
			createAncestors: true,
			ignoreExisting: true
		});

		// Make the memory files if they don't exist
		for (let [fileName, contents] of Object.entries(this.MEMORY_FILES)) {
			let path = PathUtils.join(this.memoryDir, fileName);
			if (!await IOUtils.exists(path)) {
				await IOUtils.writeUTF8(path, contents);
			}
		}
	}
};

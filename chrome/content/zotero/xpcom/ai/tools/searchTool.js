Zotero.AI.Tools.SearchTool = new (class {
	name = 'search_papers';

	toolsets = ['web'];

	description = 'Search scholarly databases (OpenAlex / Semantic Scholar) for papers on a topic. '
		+ 'Returns title, authors, year, DOI or arXiv ID, citation count and an open-access PDF link if one exists. '
		+ 'To add a result to the library, pass its DOI or arXiv ID to add_by_identifier.';

	// JSON Schema for the arguments
	schema = {
		type: 'object',
		properties: {
			query: {
				type: 'string',
				description: 'Keywords, a paper title or a topic'
			},
			limit: {
				type: 'integer',
				minimum: 1,
				maximum: 25,
				description: 'Number of results, default 10'
			},
			source: {
				type: 'string',
				enum: ['openalex', 'semanticScholar'],
				description: 'Omit to use the user\'s default'
			}
		},
		required: ['query']
	};

	// Only the query leaves Zotero, but it goes to an outside service
	permission = 'network';

	ABSTRACT_CHARS = 500;

	async handler({ query, limit = 10, source }) {
		let results = await Zotero.AI.SearchClient.searchPapers(query, { limit, source });

		// Full abstracts across 25 results would flood the context
		return results.map(r => ({
			...r,
			abstract: r.abstract && r.abstract.length > this.ABSTRACT_CHARS
				? r.abstract.slice(0, this.ABSTRACT_CHARS) + '…'
				: r.abstract
		}));
	}
})();

Zotero.AI.ToolRegister.register(Zotero.AI.Tools.SearchTool);

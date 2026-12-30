Zotero.AI.SearchClient = new (class {
	// ----------------------------
	// Web Search
	// ----------------------------

	// ----------------------------
	// Books Search
	// ----------------------------
    
	// ----------------------------
	// Academic Papers Search
	// ----------------------------
    async searchPapers(query, { limit = 10, source = Zotero.Prefs.get('ai.paperSearch.source') } = {}) {
        limit = Math.min(limit, 25);
        switch (source) {
            case 'semanticScholar':
                return this._searchSemanticScholar(query, limit);
            case 'openalex':
            default:
                return this._searchOpenAlex(query, limit);
        }
    } 

    async _searchOpenAlex(query, limit) {
        let params = new URLSearchParams({
            search: query,
            'per-page': limit,
            select: 'display_name,authorships,publication_year,doi,best_oa_location,abstract_inverted_index,cited_by_count'
        })

        let key = await Zotero.AI.Connection('openalex');
        if (key) {
            params.set('api_key', key);
        }

        let xhr = await Zotero.HTTP.request('GET', 'https://api.openalex.org/works?' + params, {
                responseType: 'json',
                timeout: 30000
        });
        let json = xhr.response;
    }


})
Zotero.AI.LLMClient = new (class {
    async _getAPIKey() {
        let key = await Zotero.AI.Connections.getKey('llm');
        if (!key) {
            throw new Error('No API key saved -- add one in Settings → AI Assistant');
        }
        return key;
    }

    async _request({ messages, tools, signal, stream }) {
        let baseURL = Zotero.Prefs.get('ai.baseURL');
        let body = {
            model: Zotero.Prefs.get('ai.model'),
            messages,
            tools,
            stream
        };
        // OpenRouter only, sends tokens and cost in the last chunk
        if (baseURL.includes('openrouter.ai')) {
            body.usage = { include: true };
        }

        let resp = await fetch(baseURL + '/chat/completions', {
            method: 'POST',
            signal,
            headers: {
                'Authorization': 'Bearer ' + await this._getAPIKey(),
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(body)
        });
        if (!resp.ok) throw new Error(`LLM ${resp.status}: ${await resp.text()}`);
        return resp;
    }

    // Streamed: yields { delta, usage }, usage only on the last chunk
    async *chat({ messages, tools, signal }) {
        let resp = await this._request({ messages, tools, signal, stream: true });

        let reader = resp.body.getReader();
        let decoder = new TextDecoder();
        let buf = '';

        while (true) {
            let { done, value } = await reader.read();

            if (done) { 
                return;
            }

            buf += decoder.decode(value, { stream: true });
            let parts = buf.split('\n\n');
            buf = parts.pop(); // keep partial event
  
            for (let part of parts) {
                // Skip SSE comments like OpenRouter's keep-alive
                if (part.startsWith(':')) continue;
                let data = part.replace(/^data: /, '').trim();
                if (!data) continue;
                if (data === '[DONE]') return;
                let chunk = JSON.parse(data);
                yield { delta: chunk.choices?.[0]?.delta, usage: chunk.usage };
            }

        }
    }

    // Non streamed: returns the full message
    async complete({ messages, tools, signal }) {
        let resp = await this._request({ messages, tools, signal, stream: false });
        let json = await resp.json();
        return json.choices[0].message;
    }

})();
Components.utils.importGlobalProperties(['crypto', 'File']);

Zotero.Backup.S3Provider = class extends Zotero.Backup.Provider {

    _canceller = null;

	// ----------------------------
	// Main S3 Request
	// ----------------------------
	//
	// S3 has no login or session. Every request carries its own proof that we
	// know the secret key: an AWS Signature V4 in the Authorization header.
	//
	// How the signature is made:
	//   1. Build a "canonical request" -- method, path, sorted query and a few
	//      headers, in an exact text format. S3 rebuilds the same text from the
	//      request it receives, so both sides must match byte for byte.
	//   2. Hash it, then sign it with a key derived from the secret through an
	//      HMAC chain (date -> region -> 's3' -> 'aws4_request'). The secret
	//      itself is never sent, and the derived key only works for that day,
	//      region and service.
	//   3. Send the access key ID, the signed header names and the signature in
	//      Authorization, and the same x-amz-date / x-amz-content-sha256 values
	//      that were signed.
	//
	// Details:
	//   - Path-style URLs (https://endpoint/bucket/key) so any S3-compatible
	//     endpoint works (DigitalOcean Spaces, MinIO, etc.)
	//   - UNSIGNED-PAYLOAD -- the body isn't hashed, so big files don't need to
	//     be read twice; HTTPS protects the body in transit
	//   - x-amz-date must be within 15 minutes of S3's clock, or the request is
	//     rejected
	//   - Errors come back as XML -- the <Message> is pulled out for a readable
	//     error
	//   - The canceller is kept so cancel() can abort an upload on quit
	//

    // S3's URI encoding -- encodeURIComponent leaves !'()* alone, S3 doesn't
    _encode(str) {
        return encodeURIComponent(str).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
    }

    async _hmac(keyBytes, str) {
        let key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
        return crypto.subtle.sign('HMAC', key, new TextEncoder().encode(str));
    }

    async _sha256Hex(str) {
        return this._hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)));
    }

    _hex(buffer) {
        return [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2, '0')).join('');
    }

    // Folder in the bucket that all keys live under -- 'zotero/', or '' for the bucket root
    get _folder() {
        let folder = (this.config.prefix || '').replace(/^\/+|\/+$/g, '');
        return folder ? folder + '/' : '';
    }

    async _request(method, key,  { query = {}, body = null, contentType = null, responseType = 'text', successCodes = [200], path = null } = {}) {

        // Get the bucket config
        let { endpoint, region, bucket, accessKeyID } = this.config;

        // Get the times needed
        let amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
        let dateStamp = amzDate.slice(0, 8);

        // Normalize the endpoint url
        let host = endpoint.replace(/^https?:\/\//, '').replace(/\/+$/, '');

        // Objects go under the folder -- bucket requests (key '') pass the folder in the query instead
        let fullKey = key ? this._folder + key : '';
        let canonicalURI = '/' + bucket + (fullKey ? '/' + fullKey.split('/').map(s => this._encode(s)).join('/') : '');

        let canonicalQuery = Object.keys(query).sort()
                .map(k => this._encode(k) + '=' + this._encode(String(query[k])))
                .join('&');

        // Make the request object to create the signature
        let signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
        let canonicalHeaders = `host:${host}\nx-amz-content-sha256:UNSIGNED-PAYLOAD\nx-amz-date:${amzDate}\n`;
        let canonicalRequest = [method, canonicalURI, canonicalQuery, canonicalHeaders, signedHeaders, 'UNSIGNED-PAYLOAD'].join('\n');

        // Make the signature
        let scope = `${dateStamp}/${region}/s3/aws4_request`;
        let stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, await this._sha256Hex(canonicalRequest)].join('\n');

        let kDate = await this._hmac(new TextEncoder().encode('AWS4' + this.secret), dateStamp);
        let kRegion = await this._hmac(kDate, region);
        let kService = await this._hmac(kRegion, 's3');
        let kSigning = await this._hmac(kService, 'aws4_request');
        let signature = this._hex(await this._hmac(kSigning, stringToSign));

        // Same path and query as signed
        let url = `https://${host}${canonicalURI}` + (canonicalQuery ? '?' + canonicalQuery : '');

        let headers = {
            'Authorization': `AWS4-HMAC-SHA256 Credential=${accessKeyID}/${scope}, `
                + `SignedHeaders=${signedHeaders}, Signature=${signature}`,
            'x-amz-date': amzDate,
            'x-amz-content-sha256': 'UNSIGNED-PAYLOAD'
        };
        if (contentType) {
            headers['Content-Type'] = contentType;
        }

        // Make the request
        try {
            let options = {
                headers,
                successCodes,
                timeout: 0,
                cancellerReceiver: (cancel) => {
                    this._canceller = cancel;
                }
            };

            // Stream the response straight to a file -- XHR would hold all of it in memory
            if (path) {
                return await Zotero.HTTP.download(url, path, options);
            }
            return await Zotero.HTTP.request(method, url, { ...options, body, responseType });
        }
        catch (e) {
            // Only HTTP errors have a response -- cancel/network errors don't
            if (e instanceof Zotero.HTTP.UnexpectedStatusException) {
                let xhr = e.xmlhttp;
                let text = null;
                // download() fails with a fetch Response -- body has to be read async
                if (typeof xhr.text == 'function') {
                    text = await xhr.text().catch(() => null);
                }
                else if (xhr.responseType == 'arraybuffer' && xhr.response) {
                    text = new TextDecoder().decode(xhr.response);
                }
                else if (!xhr.responseType || xhr.responseType == 'text') {
                    text = xhr.responseText;
                }
                let message = text?.match(/<Message>([^<]*)<\/Message>/)?.[1];
                if (message) {
                    throw new Error(`S3 ${method} ${key || this.config.bucket} failed (${e.status}): ${message}`);
                }
            }
            throw e;
        }
        finally {
            this._canceller = null;
        }
    }


    // ----------------------------
	// Provider Class Enforced Functions
	// ----------------------------

    async test() {
        await this._request('GET', '', {
            query: { 'list-type': 2, 'max-keys': 1, prefix: this._folder }
        });
    }

    async put(key, path) {
        // Load the file as a File object (so that it can be streamed)
        let file = await File.createFromFileName(path);

        // Send the request (Zotero.HTTP.request passes it to firefox network code which reads file in chunks)
        await this._request('PUT', key, {
            body: file,
            contentType: 'application/octet-stream'
        })
    }

    async get(key, path) {
        let tmpPath = path + '.part';
        try {
            // Download to a temporary file
            await this._request('GET', key, { path: tmpPath });
            // Move to actual path once done
            await IOUtils.move(tmpPath, path);
        }
        catch (e) {
            await IOUtils.remove(tmpPath, { ignoreAbsent: true });
            throw e;
        }
    }

    async putString(key, string) {
        await this._request('PUT', key, {
            body: string,
            contentType: 'application/json; charset=utf-8'
        });
    }

    async getString(key) {
        let xhr = await this._request('GET', key);
        return xhr.responseText;
    }

    async list(prefix = '') {
        let keys = [];
        let token = null;

        do {
            let query = { 'list-type': 2, prefix: this._folder + prefix };

            // List request returns at max 1000 elements but gives a token to get more so we use that
            if (token) {
                query['continuation-token'] = token;
            }

            // Send the req
            let xhr = await this._request('GET', '', { query });

            // keys appears in lists <Key> inside <Contents>
            let doc = new DOMParser().parseFromString(xhr.responseText, 'application/xml');
            for (let elem of doc.getElementsByTagName('Key')) {
                // Strip the folder so keys match what put()/get()/delete() take
                keys.push(elem.textContent.slice(this._folder.length));
            }

            // Extract token for truncated responses
            let truncated = doc.getElementsByTagName('IsTruncated')[0]?.textContent == 'true';
            token = truncated ? doc.getElementsByTagName('NextContinuationToken')[0]?.textContent : null;
        } while (token);

        return keys;
    }

    // S3 returns 204 on delete -- also when the key doesn't exist
    async delete(key) {
        await this._request('DELETE', key, { successCodes: [200, 204] });
    }

    cancel() {
        if (this._canceller) {
            this._canceller();  // run the stored function to cancel a request
        }
    }
};


Zotero.Backup.Providers.register('s3', Zotero.Backup.S3Provider);
import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";

// Worker-compatible transport for Client ID Metadata Documents (CIMD).
//
// The CIMD plugin already validates the client_id URL (HTTPS, public host, no
// credentials) and the document itself (JSON, client_id must equal the URL it was
// fetched from). This transport enforces the network limits on top of that, so
// the guarantee does not depend on a single layer:
//   - HTTPS only, checked again here.
//   - No redirects: a 3xx response is rejected.
//   - A strict 5-second timeout, covering the headers and the body.
//   - A hard 5 KB body limit, counted while reading. Content-Length is not trusted.
//   - Only Accept and the two conditional-request headers are sent. No cookies,
//     Authorization, or other credentials.
//   - Only caching and content headers are passed back. Set-Cookie is dropped.
//
// Every failure throws, which makes the plugin fail closed.

export const CIMD_FETCH_TIMEOUT_MS = 5_000;
export const CIMD_MAX_BODY_BYTES = 5 * 1024;

const JSON_CONTENT_TYPE = /^application\/(?:[-\w.]+\+)?json\s*(?:;|$)/i;
const FORWARDED_REQUEST_HEADERS = ["accept", "if-none-match", "if-modified-since"];
const FORWARDED_RESPONSE_HEADERS = ["content-type", "cache-control", "expires", "etag", "last-modified", "date"];

function urlOf(input: RequestInfo | URL): string {
	if (typeof input === "string") return input;
	if (input instanceof URL) return input.href;
	return input.url;
}

function requireHttpsUrl(value: string): URL {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		throw new Error("CIMD metadata URL is not a valid URL.");
	}
	if (url.protocol !== "https:") throw new Error("CIMD metadata URL must use HTTPS.");
	if (url.username || url.password) throw new Error("CIMD metadata URL must not contain credentials.");
	return url;
}

function forwardedResponseHeaders(source: Headers): Headers {
	const out = new Headers();
	for (const name of FORWARDED_RESPONSE_HEADERS) {
		const value = source.get(name);
		if (value !== null) out.set(name, value);
	}
	return out;
}

// Reads the body one chunk at a time and stops as soon as it passes the limit.
async function readBodyWithLimit(response: Response): Promise<Uint8Array> {
	const reader = response.body?.getReader();
	if (!reader) return new Uint8Array(0);

	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			total += value.byteLength;
			if (total > CIMD_MAX_BODY_BYTES) {
				throw new Error(`CIMD metadata document is larger than ${CIMD_MAX_BODY_BYTES} bytes.`);
			}
			chunks.push(value);
		}
	} catch (error) {
		await reader.cancel().catch(() => {});
		throw error;
	}

	const body = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		body.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return body;
}

export const fetchCimdMetadataResource: ClientMetadataResourceFetch = async (input, init) => {
	const target = requireHttpsUrl(urlOf(input));

	const requested = new Headers(init?.headers);
	const headers = new Headers();
	for (const name of FORWARDED_REQUEST_HEADERS) {
		const value = requested.get(name);
		if (value) headers.set(name, value);
	}

	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), CIMD_FETCH_TIMEOUT_MS);
	const callerSignal = init?.signal ?? undefined;
	const abortFromCaller = () => controller.abort();
	if (callerSignal?.aborted) controller.abort();
	callerSignal?.addEventListener("abort", abortFromCaller, { once: true });

	try {
		const response = await fetch(target.href, {
			method: "GET",
			headers,
			redirect: "manual",
			signal: controller.signal,
		});

		// A 304 is only a valid answer to a conditional request. Refuse one that answers
		// nothing, and let the plugin join a valid 304 with its cached copy.
		if (response.status === 304) {
			if (!headers.has("if-none-match") && !headers.has("if-modified-since")) {
				await response.body?.cancel();
				throw new Error("CIMD metadata returned 304 without a conditional request.");
			}
			await response.body?.cancel();
			return new Response(null, { status: 304, headers: forwardedResponseHeaders(response.headers) });
		}

		// Redirects are never followed. Any 3xx is rejected here.
		if (response.redirected || (response.status >= 300 && response.status < 400)) {
			await response.body?.cancel();
			throw new Error("CIMD metadata fetch must not follow redirects.");
		}

		// Other non-200 statuses go back to the plugin, which fails the request.
		if (response.status !== 200) {
			await response.body?.cancel();
			return new Response(null, { status: response.status, headers: forwardedResponseHeaders(response.headers) });
		}

		if (!JSON_CONTENT_TYPE.test(response.headers.get("content-type") ?? "")) {
			await response.body?.cancel();
			throw new Error("CIMD metadata document must be JSON.");
		}

		const body = await readBodyWithLimit(response);
		return new Response(body, { status: 200, headers: forwardedResponseHeaders(response.headers) });
	} finally {
		clearTimeout(timeout);
		callerSignal?.removeEventListener("abort", abortFromCaller);
	}
};

import { afterEach, describe, expect, it, vi } from "vitest";
import { CIMD_FETCH_TIMEOUT_MS, CIMD_MAX_BODY_BYTES, fetchCimdMetadataResource } from "../src/cimd-transport";

const METADATA_URL = "https://client.example.com/oauth/client-metadata.json";

// The plugin passes these options. Tests call the transport the same way.
function init(extra: Record<string, string> = {}, signal?: AbortSignal) {
	return {
		headers: new Headers({ Accept: "application/json", ...extra }),
		redirect: "manual" as const,
		signal: signal ?? new AbortController().signal,
	} as unknown as Parameters<typeof fetchCimdMetadataResource>[1];
}

// Replaces the global fetch with a stub that returns the given response.
function stubFetch(response: Response | (() => Response | Promise<Response>)) {
	const mock = vi.fn(async (_input: unknown, _init?: unknown) =>
		typeof response === "function" ? response() : response.clone(),
	);
	vi.stubGlobal("fetch", mock);
	return mock;
}

function jsonResponse(body: string, headers: Record<string, string> = {}, status = 200) {
	return new Response(body, {
		status,
		headers: { "content-type": "application/json", ...headers },
	});
}

function bodyOfBytes(size: number): string {
	return "x".repeat(size);
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe("CIMD transport: successful retrieval", () => {
	it("returns the document body and its JSON content type", async () => {
		const doc = JSON.stringify({ client_id: METADATA_URL, client_name: "Claude" });
		stubFetch(jsonResponse(doc));

		const response = await fetchCimdMetadataResource(METADATA_URL, init());

		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toBe("application/json");
		expect(await response.text()).toBe(doc);
	});

	it("accepts JSON media types with parameters and suffixes", async () => {
		stubFetch(jsonResponse("{}", { "content-type": "application/json; charset=utf-8" }));
		const response = await fetchCimdMetadataResource(METADATA_URL, init());
		expect(response.status).toBe(200);
	});

	it("passes caching headers back to the plugin and drops Set-Cookie", async () => {
		stubFetch(
			jsonResponse("{}", {
				"cache-control": "max-age=60",
				etag: '"abc"',
				"set-cookie": "session=secret; Path=/",
			}),
		);

		const response = await fetchCimdMetadataResource(METADATA_URL, init());

		expect(response.headers.get("cache-control")).toBe("max-age=60");
		expect(response.headers.get("etag")).toBe('"abc"');
		expect(response.headers.get("set-cookie")).toBeNull();
	});
});

describe("CIMD transport: request hygiene", () => {
	it("sends only Accept and the conditional headers, with redirects set to manual", async () => {
		const mock = stubFetch(jsonResponse("{}"));

		await fetchCimdMetadataResource(
			METADATA_URL,
			init({
				"if-none-match": '"abc"',
				authorization: "Bearer should-not-leave",
				cookie: "session=should-not-leave",
				"x-api-key": "should-not-leave",
			}),
		);

		expect(mock).toHaveBeenCalledTimes(1);
		const [calledUrl, calledInit] = mock.mock.calls[0] as unknown as [unknown, RequestInit];
		expect(String(calledUrl)).toBe(METADATA_URL);
		expect(calledInit.redirect).toBe("manual");
		expect(calledInit.method).toBe("GET");

		const sent = new Headers(calledInit.headers);
		expect(sent.get("accept")).toBe("application/json");
		expect(sent.get("if-none-match")).toBe('"abc"');
		expect(sent.get("authorization")).toBeNull();
		expect(sent.get("cookie")).toBeNull();
		expect(sent.get("x-api-key")).toBeNull();
	});
});

describe("CIMD transport: fails closed on unsafe URLs", () => {
	it("rejects plain HTTP without calling fetch", async () => {
		const mock = stubFetch(jsonResponse("{}"));
		await expect(fetchCimdMetadataResource("http://client.example.com/m.json", init())).rejects.toThrow(/HTTPS/);
		expect(mock).not.toHaveBeenCalled();
	});

	it("rejects a URL that carries credentials without calling fetch", async () => {
		const mock = stubFetch(jsonResponse("{}"));
		await expect(
			fetchCimdMetadataResource("https://user:pass@client.example.com/m.json", init()),
		).rejects.toThrow(/credentials/);
		expect(mock).not.toHaveBeenCalled();
	});

	it("rejects a value that is not a URL", async () => {
		const mock = stubFetch(jsonResponse("{}"));
		await expect(fetchCimdMetadataResource("not a url", init())).rejects.toThrow(/valid URL/);
		expect(mock).not.toHaveBeenCalled();
	});
});

describe("CIMD transport: fails closed on bad responses", () => {
	it.each([301, 302, 307, 308])("rejects redirect status %i and does not follow it", async (status) => {
		const mock = stubFetch(new Response(null, { status, headers: { location: "https://evil.example.com/x" } }));
		await expect(fetchCimdMetadataResource(METADATA_URL, init())).rejects.toThrow(/redirect/);
		expect(mock).toHaveBeenCalledTimes(1);
	});

	it("rejects redirect status 303 and does not follow it", async () => {
		const mock = stubFetch(new Response(null, { status: 303, headers: { location: "https://evil.example.com/x" } }));
		await expect(fetchCimdMetadataResource(METADATA_URL, init())).rejects.toThrow(/redirect/);
		expect(mock).toHaveBeenCalledTimes(1);
	});

	it("rejects a response that reports it was redirected", async () => {
		const redirected = jsonResponse("{}");
		Object.defineProperty(redirected, "redirected", { value: true });
		stubFetch(() => redirected);
		await expect(fetchCimdMetadataResource(METADATA_URL, init())).rejects.toThrow(/redirect/);
	});

	it("rejects a non-JSON content type", async () => {
		stubFetch(new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } }));
		await expect(fetchCimdMetadataResource(METADATA_URL, init())).rejects.toThrow(/JSON/);
	});

	it("rejects a response with no content type", async () => {
		stubFetch(new Response("{}", { status: 200 }));
		await expect(fetchCimdMetadataResource(METADATA_URL, init())).rejects.toThrow(/JSON/);
	});

	it("passes a non-200 status back to the plugin, which fails the request", async () => {
		stubFetch(new Response(null, { status: 500 }));
		const response = await fetchCimdMetadataResource(METADATA_URL, init());
		expect(response.status).toBe(500);
	});

	it("passes a 304 back for an If-None-Match request", async () => {
		stubFetch(new Response(null, { status: 304, headers: { etag: '"abc"' } }));
		const response = await fetchCimdMetadataResource(METADATA_URL, init({ "if-none-match": '"abc"' }));
		expect(response.status).toBe(304);
		expect(response.headers.get("etag")).toBe('"abc"');
	});

	it("passes a 304 back for an If-Modified-Since request", async () => {
		const date = "Wed, 21 Oct 2015 07:28:00 GMT";
		stubFetch(new Response(null, { status: 304, headers: { "last-modified": date } }));
		const response = await fetchCimdMetadataResource(METADATA_URL, init({ "if-modified-since": date }));
		expect(response.status).toBe(304);
		expect(response.headers.get("last-modified")).toBe(date);
	});

	it("rejects a 304 when the request sent no conditional header", async () => {
		const mock = stubFetch(new Response(null, { status: 304, headers: { etag: '"abc"' } }));
		await expect(fetchCimdMetadataResource(METADATA_URL, init())).rejects.toThrow(/304/);
		expect(mock).toHaveBeenCalledTimes(1);
	});

	it("rejects a 304 when the only other headers are not conditional", async () => {
		stubFetch(new Response(null, { status: 304 }));
		await expect(
			fetchCimdMetadataResource(METADATA_URL, init({ authorization: "Bearer should-not-leave" })),
		).rejects.toThrow(/304/);
	});

	it("rejects a network error", async () => {
		vi.stubGlobal("fetch", vi.fn(async () => {
			throw new TypeError("network down");
		}));
		await expect(fetchCimdMetadataResource(METADATA_URL, init())).rejects.toThrow("network down");
	});
});

describe("CIMD transport: 5 KB body limit", () => {
	it("accepts a body of exactly the limit", async () => {
		stubFetch(jsonResponse(bodyOfBytes(CIMD_MAX_BODY_BYTES)));
		const response = await fetchCimdMetadataResource(METADATA_URL, init());
		expect((await response.text()).length).toBe(CIMD_MAX_BODY_BYTES);
	});

	it("rejects a body one byte over the limit", async () => {
		stubFetch(jsonResponse(bodyOfBytes(CIMD_MAX_BODY_BYTES + 1)));
		await expect(fetchCimdMetadataResource(METADATA_URL, init())).rejects.toThrow(/larger than/);
	});

	it("rejects an oversized body even when Content-Length claims it is small", async () => {
		stubFetch(jsonResponse(bodyOfBytes(CIMD_MAX_BODY_BYTES * 4), { "content-length": "10" }));
		await expect(fetchCimdMetadataResource(METADATA_URL, init())).rejects.toThrow(/larger than/);
	});

	it("rejects an oversized streamed body that has no Content-Length", async () => {
		const chunk = new TextEncoder().encode(bodyOfBytes(1024));
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				for (let i = 0; i < 10; i++) controller.enqueue(chunk);
				controller.close();
			},
		});
		stubFetch(new Response(stream, { status: 200, headers: { "content-type": "application/json" } }));
		await expect(fetchCimdMetadataResource(METADATA_URL, init())).rejects.toThrow(/larger than/);
	});
});

describe("CIMD transport: timeout and cancellation", () => {
	// A fetch that never answers, unless its signal is aborted.
	function hangingFetch() {
		vi.stubGlobal(
			"fetch",
			vi.fn(
				(_input: unknown, init?: { signal?: AbortSignal }) =>
					new Promise((_resolve, reject) => {
						init?.signal?.addEventListener("abort", () =>
							reject(new DOMException("The operation was aborted.", "AbortError")),
						);
					}),
			),
		);
	}

	it("rejects after the 5-second timeout", async () => {
		vi.useFakeTimers();
		hangingFetch();

		const pending = fetchCimdMetadataResource(METADATA_URL, init());
		const outcome = expect(pending).rejects.toThrow();
		await vi.advanceTimersByTimeAsync(CIMD_FETCH_TIMEOUT_MS);
		await outcome;
	});

	it("does not reject before the timeout", async () => {
		vi.useFakeTimers();
		hangingFetch();

		let settled = false;
		const pending = fetchCimdMetadataResource(METADATA_URL, init()).finally(() => {
			settled = true;
		});
		pending.catch(() => {});
		await vi.advanceTimersByTimeAsync(CIMD_FETCH_TIMEOUT_MS - 1);
		expect(settled).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		expect(settled).toBe(true);
	});

	it("aborts when the caller's signal aborts", async () => {
		hangingFetch();
		const caller = new AbortController();

		const pending = fetchCimdMetadataResource(METADATA_URL, init({}, caller.signal));
		caller.abort();

		await expect(pending).rejects.toThrow();
	});
});

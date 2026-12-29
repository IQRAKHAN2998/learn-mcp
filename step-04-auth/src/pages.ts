// Sign-in, sign-up and consent pages. Each is plain HTML with one nonce-protected script.
// The script calls Better Auth's own endpoints on the same origin. Query values are never
// written into the HTML: the browser reads them and shows them with textContent only.

const STYLE = [
	"body{font-family:system-ui,sans-serif;margin:0;padding:16px;background:#fff;color:#111}",
	"main{max-width:420px;margin:24px auto}",
	"label{display:block;margin:12px 0 4px}",
	"input{width:100%;box-sizing:border-box;padding:10px;font-size:16px}",
	"button{margin-top:16px;padding:10px 16px;font-size:16px;width:100%}",
	".error{color:#b00020;margin-top:12px}",
	".muted{color:#555;font-size:14px}",
	"@media (prefers-color-scheme: dark){body{background:#111;color:#eee}input{background:#222;color:#eee;border:1px solid #444}.muted{color:#aaa}}",
].join("");

function newNonce(): string {
	const bytes = new Uint8Array(16);
	crypto.getRandomValues(bytes);
	return btoa(String.fromCharCode(...bytes));
}

function pageHeaders(nonce: string): Headers {
	return new Headers({
		"Content-Type": "text/html; charset=utf-8",
		"Cache-Control": "no-store",
		"Content-Security-Policy": [
			"default-src 'none'",
			`script-src 'nonce-${nonce}'`,
			`style-src 'nonce-${nonce}'`,
			"connect-src 'self'",
			"form-action 'self'",
			"img-src 'none'",
			"base-uri 'none'",
			"frame-ancestors 'none'",
		].join("; "),
		"X-Content-Type-Options": "nosniff",
		"Referrer-Policy": "no-referrer",
	});
}

function layout(title: string, body: string, script: string, nonce: string): string {
	return [
		"<!doctype html>",
		'<html lang="en">',
		"<head>",
		'<meta charset="utf-8">',
		'<meta name="viewport" content="width=device-width, initial-scale=1">',
		`<title>${title}</title>`,
		`<style nonce="${nonce}">${STYLE}</style>`,
		"</head>",
		`<body><main>${body}</main>`,
		`<script nonce="${nonce}">${script}</script>`,
		"</body>",
		"</html>",
	].join("\n");
}

const SIGN_IN_BODY = `
<h1>Sign in</h1>
<form id="sign-in-form">
  <label for="email">Email</label>
  <input id="email" name="email" type="email" autocomplete="username" required>
  <label for="password">Password</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required>
  <button type="submit">Sign in</button>
</form>
<p id="error" class="error" role="alert"></p>
<p id="done" class="muted" hidden>You are signed in. Return to your app.</p>
<p class="muted"><a id="to-sign-up" href="/sign-up">Create an account</a></p>`;

const SIGN_IN_SCRIPT = `
(function () {
  var oauthQuery = location.search.slice(1);
  var form = document.getElementById("sign-in-form");
  var error = document.getElementById("error");
  document.getElementById("to-sign-up").href = "/sign-up" + location.search;

  function continueRequest() {
    if (oauthQuery) {
      location.href = "/api/auth/oauth2/authorize?" + oauthQuery;
    } else {
      document.getElementById("done").hidden = false;
    }
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    error.textContent = "";
    fetch("/api/auth/sign-in/email", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: form.email.value, password: form.password.value })
    }).then(function (response) {
      if (!response.ok) {
        error.textContent = "Sign-in failed. Check your email and password.";
        return;
      }
      continueRequest();
    }).catch(function () {
      error.textContent = "Network error. Try again.";
    });
  });
})();`;

const SIGN_UP_BODY = `
<h1>Create an account</h1>
<form id="sign-up-form">
  <label for="name">Name</label>
  <input id="name" name="name" type="text" autocomplete="name" required maxlength="100">
  <label for="email">Email</label>
  <input id="email" name="email" type="email" autocomplete="username" required>
  <label for="password">Password (at least 8 characters)</label>
  <input id="password" name="password" type="password" autocomplete="new-password" required minlength="8">
  <button type="submit">Create account</button>
</form>
<p id="error" class="error" role="alert"></p>
<p id="done" class="muted" hidden>Your account is ready. Return to your app.</p>
<p class="muted"><a id="to-sign-in" href="/sign-in">Already have an account? Sign in</a></p>`;

const SIGN_UP_SCRIPT = `
(function () {
  var oauthQuery = location.search.slice(1);
  var form = document.getElementById("sign-up-form");
  var error = document.getElementById("error");
  document.getElementById("to-sign-in").href = "/sign-in" + location.search;

  function continueRequest() {
    if (oauthQuery) {
      location.href = "/api/auth/oauth2/authorize?" + oauthQuery;
    } else {
      document.getElementById("done").hidden = false;
    }
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    error.textContent = "";
    fetch("/api/auth/sign-up/email", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.name.value,
        email: form.email.value,
        password: form.password.value
      })
    }).then(function (response) {
      if (!response.ok) {
        error.textContent = "Could not create the account. The email may already be in use.";
        return;
      }
      continueRequest();
    }).catch(function () {
      error.textContent = "Network error. Try again.";
    });
  });
})();`;

const CONSENT_BODY = `
<h1>Allow access?</h1>
<p id="details" class="muted"></p>
<p>An app wants to use your company's notes server on your behalf.</p>
<button id="allow" type="button" disabled>Allow</button>
<button id="deny" type="button" disabled>Deny</button>
<p id="error" class="error" role="alert"></p>`;

const CONSENT_SCRIPT = `
(function () {
  var oauthQuery = location.search.slice(1);
  var details = document.getElementById("details");
  var error = document.getElementById("error");
  var allow = document.getElementById("allow");
  var deny = document.getElementById("deny");

  if (!oauthQuery) {
    error.textContent = "This page needs a sign-in request from your app. Start the connection again from the app.";
    return;
  }

  var request = new URLSearchParams(oauthQuery);
  var clientId = request.get("client_id");
  var scope = request.get("scope");
  details.textContent = "App: " + (clientId || "unknown") + (scope ? " | Access: " + scope : "");

  fetch("/api/auth/get-session", { credentials: "same-origin" })
    .then(function (response) { return response.json(); })
    .then(function (session) {
      if (!session || !session.session) {
        location.href = "/sign-in" + location.search;
        return;
      }
      allow.disabled = false;
      deny.disabled = false;
    })
    .catch(function () {
      error.textContent = "Could not check your sign-in. Reload the page.";
    });

  function decide(accept) {
    allow.disabled = true;
    deny.disabled = true;
    error.textContent = "";
    fetch("/api/auth/oauth2/consent", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accept: accept, oauth_query: oauthQuery })
    }).then(function (response) {
      return response.json().then(function (body) { return { ok: response.ok, body: body }; });
    }).then(function (result) {
      if (result.ok && result.body && result.body.url) {
        location.href = result.body.url;
        return;
      }
      error.textContent = "The request could not be completed. Start the connection again from the app.";
      allow.disabled = false;
      deny.disabled = false;
    }).catch(function () {
      error.textContent = "Network error. Try again.";
      allow.disabled = false;
      deny.disabled = false;
    });
  }

  allow.addEventListener("click", function () { decide(true); });
  deny.addEventListener("click", function () { decide(false); });
})();`;

// Returns the page for a GET request, or undefined when the path is not one of these pages.
export function pageFor(pathname: string): Response | undefined {
	const nonce = newNonce();
	let html: string;

	switch (pathname) {
		case "/sign-in":
			html = layout("Sign in", SIGN_IN_BODY, SIGN_IN_SCRIPT, nonce);
			break;
		case "/sign-up":
			html = layout("Create an account", SIGN_UP_BODY, SIGN_UP_SCRIPT, nonce);
			break;
		case "/consent":
			html = layout("Allow access", CONSENT_BODY, CONSENT_SCRIPT, nonce);
			break;
		default:
			return undefined;
	}

	return new Response(html, { status: 200, headers: pageHeaders(nonce) });
}

# Changelog

All notable changes to this project are documented here. This project adheres to
[semantic versioning](https://semver.org/spec/v2.0.0.html); while the major version is `0`, a
minor bump is where breaking changes land.

## 0.13.2 - 2026-12-07

### Fixed

- **`timeout.request` no longer aborts with a `DOMException`**, whose `code` is the legacy number 23. undici passes
  the abort reason on as the request's error, including to its diagnostics channels, and OpenTelemetry's undici
  instrumentation reports `error.code` ahead of `error.name` as `error.type`, so a timeout before the response head
  was recorded as `23`. The reason is now an `Error` named `TimeoutError`, with the same message and no `code`, so
  it is recorded as `TimeoutError`. It deliberately has no `ETIMEDOUT` code: undici's dns interceptor re-dispatches
  an `ETIMEDOUT` failure to the other address family, which with `dnsCache` would have opened a second connection
  per timeout. The error a caller gets is unchanged (`TimeoutError`, code `ETIMEDOUT`); its `cause` keeps its name
  and message but is no longer a `DOMException`. A timeout after the response head is unaffected: undici reports
  its own `AbortError` there, which the instrumentation records as a cancellation. A caller's own `signal` is passed
  through as before.

## 0.13.1 - 2026-12-05

### Changed

- **No lint warnings left**, and no change in behaviour. The dedupe abort isolation checks that a request parked on
  another is one of its own handlers rather than assuming it, so a handler undici might hand it in future is passed
  through instead of failing inside dedupe.

## 0.13.0 - 2026-12-05

### Breaking

- **Only one of `json`, `form` and `body` can be set.** Two is a `ValidationError`, on a request, a client,
  `extend()` and `retryWithMergedOptions`, as got refuses them. The second one used to be dropped without a word:
  `json` won over `form`, and `form` over `body`. `body: null` counts as no body. An `extend()` naming a body
  replaces the parent's, so `extend({json}).extend({body})` still builds, as in got.
- **A `beforeRequest` hook assigning `options.json` or `options.form` is a `ValidationError`** when the request has
  a body, as got's setters refuse it. Both had already been serialised into `options.body`, so the assignment was
  silently not sent; write `options.body` instead. On a request without a body the assignment is still ignored, as
  in got.

- **A handler writing a second body in place is a `ValidationError`**: `options.body = 'x'` while `options.json`
  is set, and the same for any pair, as got's setters refuse it. Where the handler's body ranked lower it used to be
  dropped without a word; where it ranked higher (`options.json` written on a `form` or `body` request) it used to be
  sent, and is refused now too, as in got: clear the caller's body first. Not once an earlier `next` has sent those
  options, whose `json` is serialised by then.

Under `validate: false` none of these checks runs on a request, a hook, a handler or a retry, and the old behaviour
stands; a client's own options are validated when it is built either way, as every client option is.

### Changed

- **An explicit `authorization` beats new credentials on a retry**, as in got: `retry({username})` used to replace
  the caller's `Bearer` header, or one a hook wrote, with Basic auth. Only the header gotlike derived from the old
  credentials is replaced now. A copy of the request's header object handed back with new credentials keeps the
  copied header too, as got's tracked header assignment does.
- **A retry keeps the caller's `content-type` for a new body of any kind**, as got does. It used to be dropped when
  the body changed kind (`json` to `form`); only the one gotlike derived goes now.
- **A retry to another origin with no body named drops `content-type` and `content-length` with the body**, whoever
  set them, as got's `clearBody` does - a header object of the hook's own naming one included.

### Fixed

- **A retry spreading the request's own options with a new body sends that body, labelled for it.**
  `retryWithMergedOptions({...response.request.options, body})` after a `json` request carried the first attempt's
  `json` along, which outranks `body`, so the old json went out again; a new `form` was lost the same way. A `json`,
  `form` or `body` identical to the first attempt's now counts as not passed when it comes with another body, as an
  inherited `hooks` or `retry` already did. A `json` object named on its own is still serialised again, so a payload
  changed in place goes out changed.
- **A retry handing back the request's own header object no longer counts those headers as its own.** The spread
  above carries the first attempt's headers, so its `content-type` went out with the new body (a form labelled
  `application/json`), and a spread to another origin took the `authorization`, `cookie` and other credentials, the
  body and its `content-type` with it. They are dropped now, as got drops them. What the hook writes into that object
  still counts, as in got: an `authorization` other than the Basic one derived from the credentials (a Digest answer
  is no longer replaced with Basic auth), and a `content-type` other than the one derived for the old body. New
  credentials set on the handed-back options are used, also across origins. A header object of the hook's own is
  unaffected.

- **A body a handler passes to `next` is the one sent.** `next({...options, body})` on a `json` request carried the
  caller's `json` along, which outranks `body`, so the caller's json went out instead; a `form` was lost the same
  way. The handler's body now replaces the one it was handed, and a `content-type` derived for the old body goes
  with it when the handler calls `next` a second time.
- **A retry with a `FormData` body no longer sends a stale multipart boundary.** The first attempt's generated
  `content-type` was kept for a new `FormData`, so its boundary did not match the body and the server found no
  parts; after a `FormData` request, a retry with a json or raw body was still labelled `multipart/form-data`. Every
  `FormData` a retry sends now gets the header generated for its own encoding, and a generated one is dropped for
  any other body, as in got. A `content-type` the caller set is kept, as in got.
- **A retry naming no body re-encodes a `FormData`** instead of failing with
  `The body stream has already been consumed`, as got does. One of got's tests that was expected to fail passes now.

- **A retry written into `response.request.options` no longer takes the caller's credentials to another origin.**
  `o.url = other; retry(o)`, as got documents it, compared the new url with itself, so the caller's
  `authorization`, Basic auth from their credentials and the body went to `other`; `retry({})` after the same write
  skipped the check altogether. The retry now compares with what the first attempt was sent with. A credential header
  written there that differs from the one sent is still the hook's, and changed credentials are used, as in got; one
  written there unchanged, or a body changed in place, is stripped, where got keeps it. Three of got's tests that
  passed only because nothing was stripped there now fail, and are listed as that divergence; six more of its
  cross-origin retry tests pass.
- **A body written into `response.request.options` is sent.** `o.body = 'x'; retry(o)` after a `json` request sent
  the old json again. A body named on its own that equals the one sent (`retry({url: mirror, body: o.body})`) is no
  longer dropped as inherited, which sent a retry to another origin without it. A `content-type` the caller set is
  kept when a retry's body changes kind, even when it equals the one gotlike would derive; only one gotlike wrote
  goes.
- **A spread of the request's options with a header object of the hook's own is still the request's own options.**
  `retry({...o, url: other, headers: {...}})` took a raw body and Basic auth from unchanged credentials to `other`
  (and, with a copy of the old header object, its `authorization`, cookies and a `content-length` for the old body),
  credentials changed beside such a copy were ignored, a changed username took the unchanged password
  along to `other` (got sends only the username),
  and `retry({...o, url: 'https://h/p?token=new'})` put the first attempt's `searchParams` over the new url's query.
- **A json changed in place and handed back drops a `content-length` the caller set** for the old bytes, which
  failed the dispatch with a length mismatch.
- **A handler changing `username`/`password` and calling `next` again sends the new credentials**, rather than the
  Basic header derived on the first call, and the half of a pair that came from the url's userinfo is kept.
- **`beforeRequest` hooks get a copy of a `FormData` body**, so the caller's form is never changed: one reused for a
  second call carried the first call's appended signature into it. A replay encodes the caller's form, which the
  hooks then sign again, rather than repeating the field - or, after a hook moved the request to another origin,
  the form the hook assigned there, never the caller's.
- **What a hook writes into `response.request.options` is sent when it retries with an object of its own**: a body
  written there (`o.body = 'raw'; retry({headers})` sent the old json) and credentials. On another origin only what
  that object names survives, as in got, so a header or body written in place goes with the caller's; this used to
  keep a credential header written there beside a url written there, which sent more to the new origin than got.
- **A `beforeRequest` hook naming one half of the credentials keeps the other half from the url's userinfo**, as
  got does: `http://:secret@h` with `options.username = 'u'` sends `u:secret`, not `u:` - on the same origin only.
- **A `beforeRequest` hook moving the request to another origin clears the caller's `username`/`password` it did
  not change**, as a retry to another origin does. A retry of those options, or a handler's `next` again, sent
  Basic auth derived from them to the new origin; a hook changing only the password had the caller's username
  paired with it (got sends only the password).
- **A body a `beforeRequest` hook writes while moving the request to another origin replaces the caller's `json` or
  `form`**, which a retry of those options, or a handler's `next` again, serialised over it for the new origin.
- **A `json` or `form` a `beforeRequest` hook assigns on a request without a body stays ignored on a retry or a
  handler's second `next`.** It was left on the options, serialised into the retry's body, and the hook's next
  assignment refused as a second body.
- **A retry naming the request's `json` beside a new body in an object of its own is refused as two bodies**, as the
  one-body rule says, rather than the json being dropped.
- **`retry({password})` after a url carrying `user:pass` keeps the url's username**, as got does.
- **A multi-valued credential header no longer survives a retry to another origin.** A `cookie` array handed back
  untouched read as one the hook had written, because the merge copies arrays.
- **New credentials on a retry replace Basic auth derived from a url a `beforeRequest` hook wrote**, which was not
  recorded as derived and so read as set explicitly.
- **A `beforeRequest` hook's credentials reach an `afterResponse` retry.** The header derived for the first attempt
  was inherited and read as explicit, so a hook setting `options.username` on every attempt had it ignored.
- **A handler calling `next` again on a `FormData` request** sends the form again instead of failing with
  `The body stream has already been consumed`, as in got.

- **An object of the hook's own that reuses the request's `URL` names what it names.** `retry({url: o.url, body:
  o.body, ...})` after moving `o.url` in place was read as the request's options handed back, so a body and
  credentials equal to the first attempt's were dropped as inherited and the new origin got an empty, anonymous
  request.

Every rule above for `afterResponse` retries is now checked by a generated test that runs each case through got 16
and gotlike and compares the wire (`src/parity/retry-property.spec.ts`): the first request's credentials and body,
nine ways of handing the retry over, and what the hook changes. Four differences are pinned there with the value
each side sends, and in the README.

Per-request cost, measured in separate interleaved processes against a null dispatcher (medians of 8): `formOptions`,
where the one-body check runs, at 139.0ns against 137.4ns before, and a whole POST through a client with a
`beforeRequest` hook at 5584ns against 5586ns, within noise. The handler, `FormData` and retry fixes on top of
that, measured the same way (12 runs each, medians, fastest run in brackets): `formOptions` at 111.5ns against
112.1ns (108.8 against 110.0), a json POST through a client with a handler at 3289ns against 3211ns (3173 against
3147), and one with a handler and an `afterResponse` hook at 3472ns against 3399ns (3415 against 3317). The last is
the snapshot of what a request was sent with, taken before the `afterResponse` hooks can write over it, plus one
small record object: ~75-100ns, about 0.15% of a real request.

## 0.12.3 - 2026-12-03

### Fixed

- **A `beforeRequest` hook moving a `stream()` upload to another origin no longer sends the caller's body there.** What
  the caller writes into the stream is discarded and the request goes with the body the hook set, or none, as in got.
  A body given in the options of such a call used to be dropped and then waited on forever.

## 0.12.2 - 2026-12-03

### Fixed

- **A handler or `beforeRequest` hook setting `options.prefixUrl` moves the request**, as got's `prefixUrl` setter
  does. The url had already been resolved against the old prefix, so the request silently went to the old base url.

## 0.12.1 - 2026-12-03

### Changed

- **`undici` 8.12.3 → 8.14.0.** 8.12.4 is a security release; among its fixes, the redirect interceptor now strips
  credentials on a cross-origin redirect when headers are given as `[name, value]` pairs.
- The nock conformance suite targets nock 15.0.7.

## 0.12.0 - 2026-11-01

### Fixed

- **`dnsCache` under `gotlike/nock`.** The DNS interceptor ran ahead of the mock, so a mocked host was looked up
  for real and failed with `ENOTFOUND`, or missed its interceptor. It is left out while the shim is installed.
- **The README and types said undici's default is 6 connections per origin.** It is unlimited.

### Added

- **An `Options` type**, naming what a handler or `beforeRequest` hook is handed, for code annotated
  with got's.
  It is a type only; got's `Options` class still does not exist.
- **nock's type names on the shim's default export**, as in nock: `nock.Scope`, `Interceptor`, `Options`,
  `RequestBodyMatcher`, `RequestHeaderMatcher`, `Body`, `ReplyBody`, `ReplyHeaderValue`, `ReplyHeaders`,
  `StatusCode` and `ReplyFnResult`.

## 0.11.0 - 2026-11-01

### Added

- **`TimeoutError#event`** is `'response'` or `'request'`, as in got. A caller's own
  `AbortSignal.timeout()` reports `'request'`, as got's does.

## 0.10.0 - 2026-11-01

### Added

- **`timeout.response`** bounds the wait for the response head, as got's does. It maps onto undici's
  `headersTimeout`, so it can fire up to ~500ms late or during a stalled upload, and without a
  `timeout.request` undici's 300s limit between body chunks still applies, where got has none. It was a
  `ValidationError` before.
- **`Got` is generic**, as got's is: `Got<{responseType: 'text'}>` names a client whose quiet body is
  `string`. A bare `Got` stays any client, so its quiet body stays `unknown`.

### Fixed

- **`form` is typed as loosely as got's**, so a `Record<string, unknown>` or an interface no longer needs
  a cast. An object as a value is still a `ValidationError` at runtime, and so now is a `form` that isn't
  a plain object or a `URLSearchParams`, such as a `Map` or an array, as in got.

## 0.9.1 - 2026-10-31

### Fixed

- **`engines` requires node `>=22.19`**, the floor of the pinned undici 8.12.3. It said `>=22.12`, where
  importing gotlike crashes in undici's decompress interceptor.

## 0.9.0 - 2026-10-31

### Added

- **`.json(schema)`** validates against a [Standard Schema](https://standardschema.dev) and rejects
  with a `SchemaValidationError`.
- **`response.trailers`**, filled in once the body has been read.
- **A hook can throw `new HTTPError(response)` or `new ParseError(cause, response)`**, got's
  signatures. A `RequestError` a hook throws is reported as it is, and an `HTTPError` under
  `throwHttpErrors: false` resolves with the response it carries.

### Changed

- **`undici` is pinned to an exact version** (`8.12.3`), since this package reaches past its public
  api and 8.12 made every followed redirect throw. `package.json` is the only lock an installer gets.
- **The nock shim follows nock 15.** A miss on a mocked origin is a real **501 response** whose json
  body carries `ERR_NOCK_NO_MATCH`, rather than a failed request, so a `throwHttpErrors: false` client
  resolves. A reply callback takes nock 15's `(request) => [status, body, headers]`, with a fetch
  `Request`: call `await request.json()`, since nothing is parsed for it any more. A nock 14 style
  `(uri, body)` callback hangs, as it does under nock 15, and `this.req` is gone.
- **A request retried by an `afterResponse` hook runs no `afterResponse` hooks**, as in got 16.2:
  `[h1, h2, h3]` with `h2` retrying gives `h1, h2`, where it gave `h1, h2, h1`.
- **`beforeError` hooks must return the error to report.** Anything else is a `TypeError`, as in got
  16, where it used to be ignored.
- **`mutableDefaults` is inherited by `extend()`** unless the extension names it, as in got 16.2.
- **`response.ok` is false exactly when `throwHttpErrors` would throw**, so a 304 or a 3xx that was
  not followed is `ok`, rather than only a 2xx.
- **A UTF-8 BOM is stripped from `body`** and a BOM-prefixed JSON body parses, which is got 16.2's
  behaviour too; only `rawBody` still differs.
- The conformance suites target got 16.2.0 and nock 15.0.5, CI's conformance job and `.nvmrc` use
  node 26.

### Fixed

- **A cross-origin 301/302 of a PUT, PATCH or DELETE drops its body and `content-*` headers**, as in
  got. undici kept them, so the payload went to whatever host the redirect named.
- **A one-shot body** - a Web stream, or anything that is its own iterator - **is no longer retried or
  redirected empty.** undici sent an empty body and resolved as a success, losing the upload silently.
- **A `Readable` body failing while a hook is pending** no longer takes the process down, and one that
  has already ended is refused rather than waited on forever.
- **`Retry-After` is waited out as asked**, up to `maxRetryAfter`, `timeout.request` or what a timer
  can hold. It was capped at `maxTimeout`, and a garbage header removed the backoff altogether.
- **`maxRetryAfter` caps the `Retry-After` honoured** rather than acting as a boolean. `0` ignores the
  header and retries on the ordinary backoff, where got does not retry.
- **A redirect's fragment reaches `response.url` and `redirectUrls`**, a `location` with none
  inheriting the previous url's, and its userinfo is left out of them.
- **A `location` undici cannot request** (`file:`, `data:`) fails as `ERR_UNSUPPORTED_PROTOCOL`, naming
  that scheme and carrying the response. A repeated `location` header uses the first, as in got.
- **Piping a stream into a proxy's response closes that response if the stream fails**, as got does.
  It left the proxy's client waiting forever.
- **A literal `?` in a query value** matches in the nock shim. `?a=b?c` never equalled the `?a=b%3Fc`
  undici stored.

## 0.8.0 - 2026-09-28

### Added

- **`https` TLS options under got's names** - `rejectUnauthorized`, `certificateAuthority`, `key`,
  `certificate`, `passphrase`, `pfx`, `checkServerIdentity`, `serverName`, `ciphers`, `minVersion`,
  and the rest of got's list. They configure the client's dispatcher, so they are create/extend only;
  `extend()` merges them one level deep. `https.alpnProtocols` is refused by name: undici negotiates
  ALPN itself.
- **`followRedirect` as a function**, asked about each redirect with its status, headers and url. A
  `false` makes the redirect the response, a success rather than an `HTTPError`, as in got. It used
  to be accepted and never called, and no redirect was followed at all.
- **`client.defaults.options` reads the client's options back** - `prefixUrl`, `headers`, `timeout`,
  ... - live, so a `merge()` shows up. It held only `merge()`, so every read was a silent
  `undefined`. Writing through it is a `ValidationError`.
- **`hooks.init`**, as got calls it: on a copy of each call's options before they are validated, and
  on `extend()`'s, so a client can accept an option of its own.
- **A `beforeRequest` hook can answer the request** by returning `{statusCode, headers, body}`; the
  body is parsed by `responseType` and the `afterResponse` hooks and `throwHttpErrors` apply.
- **`parseJson` / `stringifyJson`**, used for `json` bodies, `json` responses and `.json()`.
- **`UploadError`** (`ERR_UPLOAD`) for a `body` stream that errors while it is sent.
- **nock shim**: `allowUnmocked` (a miss on that host goes to the real server), `nock.isDone()`,
  `nock.activeMocks()`, `scope.pendingMocks()`/`activeMocks()`, `.optionally()`, `.basicAuth()`,
  `scope.matchHeader()`, which also applies to interceptors added before it, and `persist(false)`.
- **Assigning through `client.defaults.options` on a `mutableDefaults` client** -
  `client.defaults.options.headers.authorization = token`, as got allows - is a `merge()` of that
  option.

### Changed

- **`nock.pendingMocks()` returns nock's strings** (`GET http://host:80/path`) rather than undici's
  interceptor objects, and a scope's `done()` throws nock's `Mocks not yet satisfied:` message.
- `RequestOptions['followRedirect']` and `FormedOptions['followRedirect']` are `boolean | function`.
- **A scope's `isDone()`/`done()` answer for that scope**, as nock's do, rather than for every scope
  on its origin.

### Fixed

- **`nock(host).get(path).reply(200).persist()` persists the interceptor**: `persist()` on a scope
  only reached interceptors added after it, so this common spelling answered once.

## 0.7.0 - 2026-09-28

### Added

- **got's promise shortcuts**: `client.get(url).json()`, `.text()` and `.buffer()`, on every verb and
  on the callable client. `.buffer()` is byte-exact; a shortcut's result has the shortcuts too, as
  got's does. `.json()` does not add `accept: application/json` - set `responseType: 'json'` for
  that. Measured against a null dispatcher, no cost beyond noise.
- **`response.requestUrl`, `response.redirectUrls` and `response.statusMessage`**, as in got.
  `statusMessage` is node's standard phrase for the status.
- **`ReadError`** for a failure reading or decompressing the body once the head has arrived, and
  **`MaxRedirectsError`** (`Redirected 10 times. Aborting.`, `ERR_TOO_MANY_REDIRECTS`) for a redirect
  chain past the limit - which used to be an `HTTPError` for the last 3xx.
- A README list of what is not implemented, built from running got's and nock's own suites.

### Changed

- **A `url` in an options object is refused, as in got 16.** `client({url})`, `client.get({url})`,
  `client.get(url, {url})`, `client.stream({url})`, `extend({url})` and `createClient({url})` are
  all a `ValidationError` with got's message, `The \`url\` option is not supported in options
  objects. Pass it as the first argument instead.` gotlike used to accept it because got 12 and 14
  did; that made a call that works here and throws under got 16. Pass the url as the first argument.
  `retryWithMergedOptions({url})` still takes one, as got's does. `RequestOptions` (and so
  `ExtendOptions`) no longer has a `url` key; `FormedOptions`, `RequestError#options` and the retry's
  argument still do, so code reading `response.request.options.url` should type it as
  `FormedOptions`.
- **Errors use got's wording and codes where callers match on them**: `timeout.request` is
  `Timeout awaiting 'request' for 5000ms`; an abort is `This operation was aborted.`; a connection
  the server reset is `ECONNRESET` (undici's `UND_ERR_SOCKET` stays on `cause`); an unsupported
  protocol is `ERR_UNSUPPORTED_PROTOCOL` / `Unsupported protocol: ftp:`; a call with no url is
  `Missing \`url\` property`. A body-read failure is now a `ReadError` (a `RequestError` subclass).
- **A redirect loop is followed to the limit**, as got does, and ends in `MaxRedirectsError`, rather
  than undici's `Redirect loop detected` on the first repeat.
- **The nock shim reports a miss as nock does**: `Nock: No match for request ...` with
  `ERR_NOCK_NO_MATCH`, or `Nock: Disallowed net connect for "host:port/path"` with `ENETUNREACH`,
  instead of undici's `UND_MOCK_ERR_MOCK_NOT_MATCHED`. A test matching the old code needs updating.

### Fixed

Everything here was found by running got's and nock's own test suites against gotlike
(`conformance/`).

- **Post/Redirect/Get to the same url is followed.** `POST /orders` -> `303` -> `GET /orders` failed
  with undici's `Redirect loop detected`, whose loop check compares urls and ignores that the method
  changed. A same-method redirect back to itself is still refused as a loop.
- **A cross-origin redirect drops `cookie2`** as well as `authorization`, `cookie` and
  `proxy-authorization`, as got does.
- **`retryWithMergedOptions(response.request.options)` works** - the form got documents. The formed
  options carry the client's `hooks`, `retry` and `handlers`, so on any client with an
  `afterResponse` hook the retry was a `ValidationError`. The client's own values are now let through;
  a *different* `hooks` or `retry` is still refused.
- **got's `agent: {http: new Agent()}` shape is a `ValidationError`** naming the problem, instead of
  every request failing with `base.compose is not a function`.
- **A body cut off mid-way reports the reset** (`UND_ERR_SOCKET`) when retries are on, rather than
  undici's `server does not support the range header and the payload was partially consumed` from its
  attempt to resume it.
- **`nock(host).get(path).reply()` with no arguments replies with an empty 200**, as nock does. It
  reached undici with no status code and failed every request it matched.
- **`nock(host, options)` applies its options.** The second argument was dropped, so scope-level
  `reqheaders`, `badheaders` and `conditionally` were ignored and interceptors matched requests nock
  would have refused. `allowUnmocked` and `filteringScope` are accepted but still not applied (both
  fail closed).
- **A RegExp header matcher only matches a header that was sent** - `/./` matched a request without
  the header, because undici tests `'undefined'`. Array and number header values, and a `host`
  requirement on a request that set no `host`, now compare as nock compares them.
- **An object body matcher matches an urlencoded form body**, as nock parses one; only JSON was
  parsed, so `nock(host).post('/login', {user: 'a'})` never matched `form: {user: 'a'}`.
- **`reply(200, false)` sends `false`** (and a number its text); a falsy body was sent empty.
- **A stream decompression failure is a `ReadError`** with the `beforeError` hooks applied; it reached
  the caller as the raw zlib `Error`.
- **An upload that never connects fails a `pipeline()` into it.** The upload stream finished as soon
  as its body was buffered, so `await pipeline(source, client.stream.put(url))` resolved for a
  request that was refused; `finish` now waits for the response head, as got's does.
- **A stream emits no `response` event for a status `throwHttpErrors` refuses**, as in got - only
  the `HTTPError`. `stream.response` still resolves with the head.

## 0.6.0 - 2026-09-27

### Fixed

- **Any callable client is now assignable to `Got`.** `Got` was typed as a *text* client, so
  `const c: Got = gotlike.extend({responseType: 'json'})` - and the same for a `buffer` client -
  did not compile: a json client's quiet `delete()` resolves to `Response<unknown>` and `Got`'s
  claimed `Response<string>`. The docs said it worked and nothing checked it. A quiet call through a
  `Got`-typed value now reads `unknown`, since it could be any client; a type argument or a per-call
  `responseType` still settles it. The default client and `createClient()` still read `string`.

### Changed

- A bare `new Gotlike()`, with no options, types a quiet call's body as `unknown` rather than
  `string` - its type parameter is the any-client one. Pass options, or use `createClient()`, to
  keep `string`. Runtime behaviour is unchanged.

## 0.5.0 - 2026-09-27

### Added

- **`mutableDefaults` and `client.defaults.options.merge()`**, as in got - for merging a refreshed
  credential into a client from a hook. Request-level options only; merging into a client without
  `mutableDefaults`, or merging an option the client consumed when it was built (`hooks`, `retry`,
  `agent`, ...), is a `ValidationError` where got silently does nothing. Not inherited by
  `extend()`, matching got. No per-request cost: measured against a null dispatcher, 3682ns before
  and 3659ns after (median of 15 interleaved runs).

### Fixed

- **A function body matcher is handed the parsed body, as nock hands it.** undici passes a body
  matcher the body as it arrived - a `Buffer`, or nothing at all - so a predicate reading a field,
  `nock(host).post('/rpc', (body) => body.method === 'items.list')`, read `undefined` and never
  matched. Since an unmatched interceptor on a mocked origin fails closed, that surfaced as a mock
  that looked right and a request that errored. The predicate now gets the body parsed as JSON when
  it parses, and the text otherwise (`''` for no body), which is nock 14's `lib/match_body.js`.
  nock's third case - an urlencoded body parsed into an object - is not reproduced and is pinned as a
  divergence: undici gives a body matcher no headers and applies it a second time after dispatch
  returns, so the content-type cannot be read consistently for both calls.

## 0.4.0 - 2026-09-27

### Security

- **A url is sent to the host its own parser names.** For the special schemes this client sends,
  WHATWG URL treats `\` as a path separator - so `http://allowed.host\@attacker.host/p` is host
  `allowed.host` with the path `/@attacker.host/p` to `new URL`, to undici and to got. The scan
  that pulls `user:pass@` out of a url stopped only at `/`, `?` and `#`, so it ran the authority
  past the backslash, found the `@` inside it, and **rewrote the url to `http://attacker.host/p`** -
  sending the request, and an `Authorization` header minted out of the fake userinfo, to a host no
  parser had ever named. An application that allowlists `new URL(input).hostname` and then passes
  the string to the client - which is how an SSRF filter is written - saw the allowed host and
  reached the other one. Only reachable with `parseUserinfo` on, which is the default. ASCII tab,
  LF and CR are now stripped out of the extracted credentials too, as the URL parser strips them
  out of a url before parsing it. Pinned against `new URL` in the spec and against got 16 in the
  parity suite.

### Fixed

- **A `timeout.request` no longer grows the heap for every request made with a shared `signal`.**
  A caller's own `signal` was combined with the request deadline's through
  `AbortSignal.any([options.signal, controller.signal])`, which registers the composite in the
  **source** signal's internal dependant-signal set - with no API to take it back out. So every
  request made with both a `signal` and a `timeout.request` left one unreclaimable entry behind
  on the caller's signal, for as long as that signal lived: measured at **485 bytes a request**,
  uncollectable after a forced GC, and 1971 entries still attached after 2000 requests. The
  pattern it punishes is the ordinary one - a process-lifetime "abort everything on shutdown"
  controller passed to every call - where it grows without bound. The deadline now forwards the
  caller's signal through an `abort` listener that `release` removes when the request settles,
  which is what undici does with a signal it is handed. Behaviour is unchanged: the abort reason
  travels as it did, and an already-aborted signal still fails the request immediately.

- **Destroying a stream yourself is no longer reported as a failed request.** Stream failures are
  normalised by wrapping `_destroy`, which Node calls for *every* destroy - so a consumer tearing
  the stream down ran the client's `beforeError` hooks with a `RequestError` describing something
  that never happened, and rewrote `stream.errored` to match. Measured:
  `pipeline(stream, destinationThatThrows)` reported `ERR_REQUEST_ERROR: disk full`, and a plain
  `stream.destroy()` reported `ERR_ABORTED`. For anything proxying a download that is a spurious
  error on every client disconnect, and the hooks were awaited inside the destroy callback, so a
  slow one delayed the teardown of a stream the caller had already abandoned. Only the request's
  own failures are normalised now - a destroy with no error, and any error reaching a stream that
  has already delivered its head and did not come from undici or the signal, is passed through
  untouched. Truncated bodies, socket resets, timeouts, aborts and pre-response failures are
  unchanged.

- **A hook or a retry status pushed through `response.request.options` no longer reconfigures the
  client.** `usedHooks` handed back the very array on `baseOptions`, so
  `client.baseOptions.hooks.beforeRequest` *was* `client.beforeRequestHooks` - and since `hooks`
  and `retry` are aliased onto the formed options by design, the live chain was reachable from
  `response.request.options.hooks` and `error.options.hooks`. A `push` through either added a hook
  to the client permanently, and one made during the hook loop ran in the request that made it.
  `retry.statusCodes`/`retry.methods` had the same hole by the same route, shared with every
  client `extend()`ed from the same parent, so a push there widened what an already-built client
  retried. Both are snapshotted at construction now, as `retry.errorCodes` already was.

- **A timed-out request is retried, as got retries one.** With `timeout.request` set, a client
  configured `{retry: {limit: n}, timeout: {request: ms}}` - the ordinary shape for a flaky
  upstream - made exactly **one attempt** for a hung or unresponsive server, whatever
  `retry.errorCodes` said. Two things caused it, and both are fixed. undici's default
  `errorCodes` do not cover a timeout at all (got's do), so the code is now in the default list,
  and got's own spelling `ETIMEDOUT` is translated to the two codes undici actually raises rather
  than silently matching nothing. And aborting through a signal is the one failure undici will
  never retry - its `RetryHandler` propagates outright when the connection was aborted - while
  the deadline signal, armed before the dispatch, always beat undici's own `headersTimeout`,
  armed once the request has been sent; the deadline now defers its abort once, by 700ms, for an
  attempt undici could still retry. Measured against got 16: an upstream that never answers ran
  four attempts there and one here. Socket resets and retryable statuses were retried throughout,
  which is why this went unnoticed. Nothing about a request that *succeeds* changes, a trickling
  body keeps its exact deadline (undici does not retry after a response head, so there is nothing
  to wait for), and a `timeout.request` under 1s keeps its exact deadline and is still not
  retried, because undici cannot report a timeout of its own any sooner - which is now in the
  README rather than left to be discovered.

### Documented

- **An array `form` or `searchParams` value is recorded as a divergence from got.** `form:
  {a: [1, 2]}` goes out as `a=1&a=2` here and as `a=1%2C2` in got - the same
  `new URLSearchParams(form)` artefact as the `null`/`undefined` rule already recorded - which is
  a silent wire difference for an identical call, so a `form` being ported that passes an array
  is worth checking. `searchParams: {a: [1, 2]}` diverges the other way: got rejects an array
  value outright, so this is more permissive rather than different on the wire. Both are now in
  the README's table and pinned as `divergence` scenarios in the parity suite, and the property
  generators reach `number` and `boolean` values (they built strings only), which is the shape
  blind spot that hid this.

- **The options a response reports being sent with no longer alias the client's own.**
  `response.request.options` and `error.options` hand every caller the options the request was
  formed with, and on a client with no hooks and no handlers those still shared the client's
  `timeout` and `searchParams` objects - so `response.request.options.timeout.request = 1`, or any
  logging or retry wrapper that normalises what it is shown, moved that client's deadline for
  every later request it made. The copies were gated on the client having something that could
  write (a handler, a `beforeRequest`/`afterResponse`/`beforeError` hook); they are unconditional
  now, guarded only by the option being set at all. The invariant test drives every option through
  both routes - a hook's write and a write through the response - because a row driven only
  through a hook passes vacuously on the shape that was broken.
- **An agent-level option named beside an `agent` is refused rather than ignored.**
  `{agent: new ProxyAgent(...), connections: 128}` accepted `connections` and did nothing with it:
  the dispatcher is used exactly as it stands, and there is no way to ask a `ProxyAgent` for a copy
  of itself with one option changed. The mirror image - an agent option on a client that was
  already handed a dispatcher - was already a `ValidationError`, so one rule had two halves and the
  quiet half is the one written by accident. Now a `ValidationError` on every construction path
  (`new Gotlike`, `createClient`, `extend`). Inheriting a dispatcher, retuning an auto-built one,
  and replacing one outright are unaffected.
- **Empty credentials send no `authorization` header.** `{username: ''}`, `{username: '',
  password: ''}` and `http://@host/` each sent `Authorization: Basic Og==` - an anonymous
  credential an upstream is free to reject or log - where got sends nothing at all, because node's
  `urlToHttpOptions` derives `auth` only from a non-empty username or password. A
  `{username: config.user ?? ''}` that meant "no credentials" now means it. The userinfo still
  comes off the url either way, and a password with no username still authenticates.
- **Clients no longer share one `headers` object.** Every client built without headers of its own
  took `defaultOptions.headers` by reference - one module-level `{}` for the whole process - so a
  write through `client.baseOptions.headers` would have shown up on every client created
  afterwards. A caller's own object is copied too, as `context`/`timeout`/`retry` already were,
  since `extend()` reads it back.
- **An empty response body is no longer a parse failure under `responseType: 'json'`.** Parsing was
  short-circuited only for the statuses that *cannot* carry a body - 204, 205, 304 and HEAD - so
  every other zero-length body fell into `JSON.parse('')` and came back out as a `ParseError`. All
  of these are ordinary responses, and a json-typed client rejected all of them: a `201 Created`
  with nothing in it, a `200` with `content-length: 0`, a `3xx` read with `followRedirect` off.
  Measured against got 16, which resolves each with `body: ''` - its `parseBody` tests
  `rawBody.length === 0` before it ever reaches the JSON codec. The bodyless statuses keep their
  `undefined`, which remains a recorded divergence. A body that is non-empty and unparseable is
  still a `ParseError`, and on an error status the status still wins.
- **`extend()` no longer discards a dispatcher you passed it.** An extension naming any agent-level
  option (`connections`, `keepAliveTimeout`, `http2`, `pipelining`, `dnsLookup`, `connectTimeout`)
  replaced the parent's `agent` with a freshly built `undici.Agent` - so
  `extend({agent: new EnvHttpProxyAgent()}).extend({connections: 128})` sent every request
  **direct, bypassing the proxy**, with no error and nothing on the wire to say so. Both halves of
  that composition are documented in the README. A caller-supplied dispatcher cannot be rebuilt
  from those options (there is no way to ask a `ProxyAgent` or an `H2CClient` for a copy of itself
  with one option changed), so the combination is now a `ValidationError` telling you to pass a new
  `agent` instead. Inheriting, retuning an auto-built dispatcher, and replacing one outright all
  behave as before.
- **`searchParams: {a: null}` is sent as `?a=` rather than dropped.** `null` and `undefined` were
  treated as one value and both discarded, which lost a parameter off the wire: got sends
  `?a=&b=1` for `{a: null, b: 1}` where this sent `?b=1`. Silent, and a real semantic change for
  an upstream that tells "absent" from "present and empty" - a filter being cleared, a tri-state
  flag, anything signing over the canonical query. got's rule is now implemented: `null` appends an
  empty value, `undefined` is skipped, per item inside an array too. `form` gets the same rule,
  which is a deliberate divergence from got there (it serialises a form with
  `new URLSearchParams(form)`, sending the literal text `a=null` and `b=undefined`) and is recorded
  in the README's divergence table and pinned in the parity suite.
- **An empty `url` under a `prefixUrl` keeps the prefix's trailing slash.** got normalises
  `prefixUrl` to end in `/` and resolves `''` against it, so `client.get('')` requests `/api/`;
  this handed back the prefix verbatim and requested `/api`, which a server is free to answer with
  a 301 - not followed by default here, so it surfaces as the redirect itself - or a 404. Only
  differed for a `prefixUrl` written without a trailing slash, which is the form the README's own
  examples use.
- **A hook or handler writing through `options.searchParams`, `options.timeout` or
  `options.handlers` no longer reaches the client, or the caller's own options object.**
  `formOptions` allocates `headers` and `context` per request for exactly this reason; these three
  were handed over by reference whenever a single side carried them, so the write landed on the
  object the client keeps. Measured: a `beforeRequest` hook adding one query parameter put it on
  **every later request the client made**, and `options.timeout.request = 5` for one request moved
  the client's deadline permanently, so everything it sent afterwards timed out. When the option
  came from the call rather than the client, the same write mutated the caller's own literal, which
  accumulates across calls that reuse it. Guarded by one boolean, so a client with neither handlers
  nor hooks - which has nothing that could write - allocates nothing extra.
- **A stream emits `response` before any of the body reaches the caller**, which is got's ordering
  and what the got-shaped proxy depends on: `stream.on('response', copyHead); stream.pipe(res)`.
  The emit was deferred to a `setImmediate` so that a caller could attach a listener after
  `await stream(...)` at all, but attaching a `data` listener - which `pipe()`, `on('data')` and
  `for await` all do, in the same synchronous block - starts the body flowing on a
  `process.nextTick`, which runs first. Measured against got 16 on the same server: `data` then
  `response` here against `response` then `data` there, so a status and headers copied onto an
  outgoing response landed *after* body bytes had already been written to it. The head is now
  announced from a `newListener` hook, which fires before the listener is registered and before the
  flow starts. Only the bodyless path was affected; the upload path already emitted in order.
- **An `afterResponse` retry ignores an option the hook names as `undefined`**, as every other
  route into a request already did. The retry merged with a plain spread, and a key that is
  *present* with the value `undefined` wins a spread - which is the shape a refresh hook writes
  constantly, forwarding `{headers, method: req.method, throwHttpErrors: cfg.throwHttpErrors}` from
  somewhere any of those can be absent. `retryWithMergedOptions({method: undefined})` replayed a
  POST as a **GET**, `{throwHttpErrors: undefined}` resolved the 401 that triggered the retry as a
  success, `{responseType: undefined}` handed back a `Buffer` instead of parsed json, and
  `{url: undefined}` failed the dispatch outright. got skips `undefined` when it merges, and so did
  `formOptions` here; the retry path is the one route that bypasses it and had not been given the
  same rule.
- **A stream failure carries `error.response` when a response had arrived.** Both stream paths
  reported `error.response` as `undefined` for a failure that happened *after* the head - a
  truncated download, a socket reset mid-body - where the identical failure on the promise API
  carried the status, headers and `request.options`. The documented contract is that `response` is
  absent only when the request failed before a response arrived, and the promise API always
  honoured it.
- **`retryWithMergedOptions({followRedirect: true})` is a `ValidationError`**, as the same option
  on an ordinary call has always been. The retry path carried its own copy of the per-request
  checks and this one was missing from it, so a hook asking for redirects was silently ignored.
  Both routes now share one `validateRequest`.
- **A throwing `beforeRequest` hook leaves the options uninstrumented.** The write-tracking `Proxy`
  on `options.headers` and the accessor on `options.body` were only taken back off when the hook
  loop *finished*, so a hook that threw left both in place on the options handed to the
  `beforeError` hooks and out on `error.options`.
- **`extend()` shares the parent's dispatcher** unless the extension names `agent` or an
  agent-level option. A client built with any of `connections`, `keepAliveTimeout`,
  `keepAliveMaxTimeout`, `connectTimeout`, `pipelining`, `http2` or `dnsLookup` handed every client
  extended from it a brand new `undici.Agent` - for a change of headers, of `prefixUrl`, of
  anything. Parent and child shared no sockets, each held a pool of its own up to `connections`,
  and the Agents left behind were never closed, so deriving a client per upstream multiplied the
  process's connections silently. An explicitly passed `agent` was inherited all along, so the two
  ways of configuring the transport disagreed with each other.
- **`delete options.body` in a `beforeRequest` hook removes the body.** The write-tracking accessor
  went with the deleted property, so nothing recorded the hook's intent and the body it had just
  removed was put back and sent. Only on a client that *has* `beforeRequest` hooks - one without
  them never installs the accessor - so the identical hook sent a body on one client and not on
  another. `options.body = undefined` was always correct and is unchanged.
- **A `searchParams` or `form` value that cannot be serialised is a `ValidationError`**, not a
  `RequestError`. Option *values* are checked when the query is built, inside the pre-request work,
  and the wrapper there flattened the class - so `searchParams: {a: {}}` reported itself as a
  transport failure and ran the `beforeError` hooks, where the identical mistake one option along
  threw. Such a value is now also rejected at create/extend, rather than constructing a client
  whose every request fails.
- **`context`, `timeout` and `retry` passed to a client are copied**, like `hooks`, `handlers` and
  `searchParams` already were. Mutating the object you passed to `createClient()` afterwards
  reached every later request the client made - for `timeout` that meant a deadline could be moved
  out from under a client that was already built.

## 0.3.0 - 2026-09-13

`0.2.0` was published in June 2024 and was ~470 lines. This release is effectively a rewrite: the
client it replaces got most of got's *shape* right and most of its *behaviour* wrong. Read the
breaking list before upgrading - several of these were silent in `0.2.0` and are loud now.

Every "matches got" claim below is enforced by a differential test suite that runs the same
scenario through real got 16 and through gotlike and compares both the caller-visible result and
what reached the server (`npm run parity`). The mocking shim is compared against real nock 14 the
same way.

### Breaking

- **`followRedirect` now defaults to `false`**, and can only be set on create/extend - a
  per-request `true` is a `ValidationError`. undici allocates a redirect handler on every request
  once its interceptor is composed, which measured at ~80% of this client's entire per-request
  overhead. Opt in with `gotlike.extend({followRedirect: true})`.
- **Hooks are arrays, and are read from the client's options only.** `0.2.0` took a single function
  per hook and a `hooks` object passed to an individual call. Both are gone; the shape is got's.
- **`afterResponse` hooks take `(response, retryWithMergedOptions)`**, not `(response, options)`,
  and may retry the request the way got's do.
- **`HTTPError.code` is now got's `ERR_NON_2XX_3XX_RESPONSE`**, not `ERR_HTTP_ERROR`.
- **`HTTPError.message` names the request**: `Request failed with status code 403 (Forbidden): GET
  http://host/path`. The query string is deliberately cut off, unlike got's - a query carries api
  keys, signatures and session tokens, and got's message puts them in every log line and APM group
  that prints the error. `error.response.request.options.url` still holds the full url.
- **Every other error carries the underlying `code` and message.** A connection refused now reports
  `ECONNREFUSED` with node's own message; `0.2.0` flattened everything to `ERR_REQUEST_ERROR` and
  the literal string `'Request error'`, which made a DNS failure, a refused socket and a malformed
  url indistinguishable to anything matching on `code` or grouping on `message`.
- **Options are validated.** An unknown or malformed option throws a `ValidationError`
  (`code: 'ERR_INVALID_OPTION'`) instead of being ignored. `validate: false` on create/extend turns
  the check off. In particular `timeout: {request: 0}`, `Infinity` and `NaN` are now rejected -
  `0` used to mean "time out immediately" to the deadline and "no timeout at all" to undici.
- **`prefixUrl` carrying a `?` or `#` is a `ValidationError`**, rather than being concatenated into
  the middle of the url.
- **`retry.limit` defaults to 2** (got's default; undici's is 5), and **`Retry-After` is honoured by
  default**. `0.2.0` derived that from `!!maxRetryAfter`, so a caller who never set that option had
  the upstream's explicit backoff silently ignored.
- **An `accept: application/json` request header is sent for `responseType: 'json'`**, as got sends
  one. A content-negotiating upstream can answer differently than it did before.
- **Requires node >= 22.12 and undici 8.**

### Divergences from current got worth knowing

Neither of these is new here; both are got moving and gotlike deliberately not following. They are
pinned in the parity suite and listed in the README's divergence tables.

- `responseType: 'buffer'` returns a **`Buffer`**; got 15 moved to a plain `Uint8Array`. `Buffer` is
  a subclass, so it satisfies anything typed for one, and callers feeding `sharp()` need it.
- A `300 Multiple Choices` carrying a `Location` is **followed** when `followRedirect` is on,
  because undici's redirect interceptor treats 300 as redirectable; got 15 stopped following it.

### Added

- **Credentials do not cross an origin.** A `beforeRequest` hook or an `afterResponse` retry that
  moves the request to a different origin loses `authorization`, `cookie`, `cookie2`, `host` and
  `proxy-authorization`, url credentials, and an unchanged body. A hook is where a url arrives from
  somewhere else, and every one of those used to take the caller's token and payload to whatever
  host the hook named. Anything the hook sets itself is kept. Matches got 16, which fixed the same
  thing; undici already did it for redirects it follows.
- **A `FormData` body is encoded as multipart.** got 15 made the `FormData` global the documented
  multipart path and undici's `request()` cannot take one - it does not reject it either, the
  request simply never leaves - so this used to hang. The encoding is byte-identical to got's,
  boundary aside, and hooks still see the `FormData` before it is encoded.
- `head()` and `query()` verbs; got's `stream.get`/`.post`/… helpers on the stream client.
- The callable client - `gotlike(url, options)` and `gotlike({url, ...})`.
- `searchParams` (merged with the client's, by got's rules), `form` bodies, and Basic auth from
  `username`/`password` or from credentials in the url.
- `context`, and the `beforeRetry`, `beforeRedirect` and `beforeError` hooks.
- Two stream paths instead of one - a `Readable` for a bodyless request, a `Duplex` whose writable
  half is the request body otherwise - with the response head as both an event and a promise, and
  every failure normalised into a `RequestError` with the `beforeError` hooks run. `0.2.0` sent
  everything through `undici.pipeline`, which cannot replay a body across a redirect.
- `response.ok`, `response.rawBody` (the bytes as received, not a re-serialisation), `retryCount`,
  `timings`, and the final url on `response.url` after a redirect chain.
- Decompression including `zstd`, advertised from what the running node can actually decode; DNS
  caching, response caching and request deduplication, HTTP/2 over TLS, pipelining and pool tuning.
- Response body typing through overloads and through the client's own `responseType`, so
  `extend({responseType: 'json'}).get(url)` types as the parsed body rather than a string.
- A far larger nock shim: object/array/RegExp/function body and query matchers, `.query(true)` and
  `.query(fn)`, `once`/`twice`/`thrice`/`times`, `delay`, `persist`, `done`/`isDone` per scope,
  `enableNetConnect`/`disableNetConnect`, and a `restore()` that puts back the dispatcher that was
  global before the import.
- Test infrastructure that is the point of this release as much as the code: the got and nock
  parity suites, property-based differential tests over generated urls, queries, headers and
  bodies, and a coverage gate (`npm run check`) that fails below 99.8% lines / 96% branches.

### Fixed

Selected - these are the ones that were silently wrong rather than merely missing:

- Per-call headers are folded to lower case at every merge point, so a per-call `Authorization` now
  replaces an instance `authorization` instead of both going out.
- A per-call `searchParams` merges with the client's instead of replacing it, so a client-level api
  key or tenant id no longer vanishes the moment a call names a parameter of its own.
- A per-call `timeout` naming no `request` no longer drops the client's deadline and leaves the
  request unbounded.
- `timeout.request` bounds each *attempt*, as got's does, rather than being a budget for the whole
  retry sequence - and it is enforced by a cancellable deadline, so a response trickling one byte at
  a time can no longer outlive it.
- `json`/`body`/`form` set on a client no longer go out on every request, GETs included.
- `prefixUrl` joining: the fragment comes off before the query is located (`searchParams` used to be
  appended *inside* a fragment and never reach the server), and every leading slash is stripped.
- A url that a `beforeRequest` hook rewrote is now the url that is dispatched.
- A parse failure on an error status runs the `afterResponse` hooks and throws `HTTPError` instead
  of failing to parse first, so a token-refresh hook sees the 401 that triggers it.
- A retry from an `afterResponse` hook re-runs only the hooks before the one that retried, drops a
  stale `authorization`, `content-type` and `content-length` when it replaces the body, and is
  bounded.
- Streams: a piped GET no longer silently returns the 302 itself; a bodyless method other than
  GET/HEAD no longer hangs forever; a failure before any response now reaches an `error` listener
  instead of leaving the caller waiting; and a failed upload fails the write rather than resolving.
- Redirects: the final url is reported, `beforeRedirect` sees a real header object (multi-valued
  headers included), and a retry starts the redirect chain over instead of inheriting the previous
  attempt's hop count.
- nock shim: object and array body matchers work at all (they used to fall through to the real
  network), a regex origin is keyed by pattern so two scopes written with it share one pool,
  `cleanAll()` empties the derived pools, query matching handles RegExp, predicate and array values,
  and an object reply body is labelled `application/json` as nock labels it.

## 0.2.0 - 2024-06-23

Initial published release: retries, a custom agent, JSON parsed outside undici, and the first
version of the nock shim.

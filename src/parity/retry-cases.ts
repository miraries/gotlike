import {Options as GotOptions} from 'got';
import type {ParityClient, Rng, WireDivergence} from './harness.ts';

/*
 * Generated `afterResponse` retries, against got 16.
 *
 * The retry merge decides, field by field, what a hook meant: which credentials and which body follow
 * the retry, and which stay behind on another origin. Every bug in its history was one combination of
 * how the first request carried something and how the hook handed the retry back - and hand-written
 * cases only ever covered the combinations someone thought of. This walks the space instead.
 *
 * The space, and what is deliberately outside it:
 *
 * - **the first request** carries its credentials as a header, as `username`/`password`, in the url's
 *   userinfo, or not at all; a cookie or none; a json, form or raw body or none, with or without a
 *   `content-type` of the caller's; `searchParams` or none.
 * - **the hook** retries in one of the shapes got supports: an object of its own, the request's own
 *   options after writing into them (`o.url = other; retry(o)`, as got documents), `{}` after the same
 *   writes, writes in place plus an object of its own, or an object of its own carrying a copy of the
 *   request's header object, or one reusing the request's `URL` or header object - or a spread of the
 *   request's options, with or without a copied header object.
 * - **what it changes**: the url (same origin, another origin, or not at all), the `authorization`, the
 *   credentials, the body, the `content-type`. Every change is to a *different* value: a value written
 *   back unchanged, or a body changed in place, is the documented divergence (got tracks the write, this
 *   compares values) and is pinned by got's own suite in `conformance/`, not explored here.
 * - A spread of the request's options (`retry({...o, x})`) is not a shape got has - its options are a
 *   class whose fields are accessors - so it is compared with got doing the same writes in place, which
 *   is what the spread means; a spread carrying a header object of its own, with got assigning that object
 *   to `o.headers` wholesale.
 * - Every body serialises to 7 bytes, old and new, json, form or raw: got keeps a stale `content-length`
 *   after a body change and truncates the new body or waits for bytes that never come. That is got's bug,
 *   and gotlike drops the stale length on purpose.
 *
 * Only a raw body is written in place: got's setters refuse `o.json = ...` once the body is serialised.
 */

const otherOrigin = (base: string) => base.replace('127.0.0.1', 'localhost');

type Credentials = 'none' | 'header' | 'options' | 'userinfo';
type Body = 'none' | 'json' | 'form' | 'raw';
type Shape =
  | 'fresh'
  | 'own'
  | 'empty'
  | 'mixed'
  | 'freshCopiedHeaders'
  | 'spread'
  | 'spreadCopiedHeaders'
  | 'freshOwnUrl'
  | 'freshOwnHeaders';

export type Input = {
  credentials: Credentials;
  cookie: boolean;
  body: Body;
  contentType: boolean;
  searchParams: boolean;
  shape: Shape;
  url: 'none' | 'same' | 'other';
  authorization: boolean;
  username: boolean;
  password: boolean;
  newBody: Body;
  newContentType: boolean;
};

const inPlace = (shape: Shape) =>
  shape === 'own' || shape === 'empty' || shape === 'spread' || shape === 'spreadCopiedHeaders';

export function generate(rng: Rng): Input {
  const shape = rng.pick<Shape>([
    'fresh',
    'own',
    'empty',
    'mixed',
    'freshCopiedHeaders',
    'spread',
    'spreadCopiedHeaders',
    'freshOwnUrl',
    'freshOwnHeaders',
  ]);
  const body = rng.pick<Body>(['none', 'json', 'form', 'raw']);
  const newBody = rng.pick<Body>(['none', 'none', 'json', 'form', 'raw']);

  return {
    credentials: rng.pick<Credentials>(['none', 'header', 'options', 'userinfo']),
    cookie: rng.bool(),
    body,
    contentType: body !== 'none' && rng.int(3) === 0,
    searchParams: rng.int(3) === 0,
    shape,
    url: rng.pick(['none', 'same', 'other', 'other'] as const),
    authorization: rng.int(3) === 0,
    username: rng.int(4) === 0,
    password: rng.int(4) === 0,
    // Written in place only as a raw body - see above.
    newBody: inPlace(shape) && newBody !== 'none' ? 'raw' : newBody,
    newContentType: rng.int(4) === 0,
  };
}

const bodyOptions = (body: Body, value: 'old' | 'new'): Record<string, unknown> =>
  body === 'json'
    ? {json: value === 'old' ? {a: 1} : {b: 2}}
    : body === 'form'
      ? {form: value === 'old' ? {aa: '1234'} : {bb: '5678'}}
      : body === 'raw'
        ? {body: value === 'old' ? 'PAYLOAD' : 'NEWBODY'}
        : {};

type Options = Record<string, unknown> & {headers: Record<string, unknown>};

export async function run(client: ParityClient, base: string, input: Input): Promise<unknown> {
  const target =
    input.url === 'same' ? `${base}/echo/same` : input.url === 'other' ? `${otherOrigin(base)}/echo/moved` : undefined;
  const headers: Record<string, string> = {
    ...(input.authorization && {authorization: 'Bearer fresh'}),
    ...(input.newContentType && {'content-type': 'text/xml'}),
  };
  const credentials = {...(input.username && {username: 'u2'}), ...(input.password && {password: 'p2'})};
  const body = bodyOptions(input.newBody, 'new');
  let retried = false;

  const hooked = client.extend({
    throwHttpErrors: false,
    timeout: {request: 2000},
    hooks: {
      afterResponse: [
        (response: {request: {options: Options}}, retry: (options: unknown) => unknown) => {
          if (retried) {
            return response;
          }

          retried = true;

          const o = response.request.options;
          // got has no spread: there the spread's writes go in place, which is what a spread means.
          const isGot = o instanceof GotOptions;
          const shape =
            isGot && input.shape === 'spread'
              ? 'own'
              : isGot && input.shape === 'spreadCopiedHeaders'
                ? 'ownNewHeaders'
                : input.shape;
          const writeInPlace = () => {
            if (target !== undefined) {
              o['url'] = target;
            }

            Object.assign(o.headers, headers);
            Object.assign(o, credentials, body);
          };

          switch (shape) {
            case 'fresh': {
              return retry({...(target && {url: target}), headers, ...credentials, ...body});
            }

            case 'own': {
              writeInPlace();

              return retry(o);
            }

            case 'empty': {
              writeInPlace();

              return retry({});
            }

            case 'mixed': {
              if (target !== undefined) {
                o['url'] = target;
              }

              return retry({headers, ...credentials, ...body});
            }

            case 'freshCopiedHeaders': {
              return retry({
                ...(target && {url: target}),
                headers: {...o.headers, ...headers},
                ...credentials,
                ...body,
              });
            }

            // got's half of `spreadCopiedHeaders`: a header object assigned wholesale, which is what
            // a spread carrying one of its own means.
            case 'ownNewHeaders': {
              o.headers = {...o.headers, ...headers};

              if (target !== undefined) {
                o['url'] = target;
              }

              Object.assign(o, credentials, body);

              return retry(o);
            }

            case 'spreadCopiedHeaders': {
              return retry({
                ...o,
                ...(target && {url: target}),
                headers: {...o.headers, ...headers},
                ...credentials,
                ...body,
              });
            }

            case 'spread': {
              return retry({
                ...o,
                ...(target && {url: target}),
                headers: Object.assign(o.headers, headers),
                ...credentials,
                ...body,
              });
            }

            // An object of the hook's own that reuses the request's `URL`, moved in place, and names the rest.
            case 'freshOwnUrl': {
              if (target !== undefined) {
                (o['url'] as URL).href = target;
              }

              return retry({url: o['url'], headers, ...credentials, ...body});
            }

            // An object of the hook's own that reuses the request's header object, written into in place.
            case 'freshOwnHeaders': {
              Object.assign(o.headers, headers);

              return retry({...(target && {url: target}), headers: o.headers, ...credentials, ...body});
            }

            default: {
              throw new Error(`unknown shape ${String(shape)}`);
            }
          }
        },
      ],
    },
  });

  const first = new URL(`${base}/status?code=401`);

  if (input.credentials === 'userinfo') {
    first.username = 'u';
    first.password = 'p';
  }

  try {
    const response = await hooked.post(first.href, {
      ...bodyOptions(input.body, 'old'),
      headers: {
        ...(input.credentials === 'header' && {authorization: 'Bearer secret'}),
        ...(input.cookie && {cookie: 'sid=1'}),
        ...(input.contentType && {'content-type': 'application/vnd.caller'}),
      },
      ...(input.credentials === 'options' && {username: 'u', password: 'p'}),
      ...(input.searchParams && {searchParams: {q: '1'}}),
    });

    return {outcome: 'resolved', statusCode: response.statusCode};
  } catch (error) {
    // The class and message are a separate, already-recorded divergence (ValidationError against
    // got's TypeError); whether it failed, and what reached the wire first, is what is compared.
    if (process.env['RETRY_DEBUG']) {
      console.log((error as Error).message.split(base).join('<base>'));
    }

    return {outcome: 'rejected'};
  }
}

/**
 * A recorded difference from got on one header of the retry, with the value each side sends.
 *
 * Both values are pinned, as `divergence` pins a scenario: the property fails if gotlike drifts, and if a
 * got upgrade changes what got does. Everything else about the case - every other header, the body, the
 * path, the first request - is still compared exactly.
 */
export type Divergence = WireDivergence;

const basic = (username: string, password: string) =>
  `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;

export function divergences(input: Input): Divergence[] {
  if (input.shape === 'freshOwnHeaders') {
    return handedBackHeaders(input);
  }

  const found: Divergence[] = [];
  const writesInPlace = inPlace(input.shape);

  /*
   * A body written into the request's options in place, over a json or form whose `content-type` got
   * derived: got never touches the header for that write and labels the new body with the old type;
   * gotlike drops the type it derived for the body that went. Not after `retry({})` to another origin,
   * where both clear the body and its headers.
   */
  // A header object of the hook's own names every header in it, the derived type included, in both.
  const ownHeaderObject = input.shape === 'freshCopiedHeaders' || input.shape === 'spreadCopiedHeaders';

  if (
    writesInPlace &&
    !ownHeaderObject &&
    (input.body === 'json' || input.body === 'form') &&
    !input.contentType &&
    input.newBody === 'raw' &&
    !input.newContentType &&
    !(input.shape === 'empty' && input.url === 'other')
  ) {
    found.push({
      reason: 'a body written in place keeps the content-type derived for the old one in got; gotlike drops it',
      request: 1,
      header: 'content-type',
      got: input.body === 'json' ? 'application/json' : 'application/x-www-form-urlencoded',
      gotlike: undefined,
    });
  }

  /*
   * Once an explicit `authorization` was in play - the caller's, or one the hook wrote into the options in
   * place - got never derives Basic auth on the request, even after the strip on another origin has taken
   * that header off and the hook has named credentials; gotlike derives it from the credentials left for the
   * new origin. A header the hook's retry names, or writes into options it hands back, survives the strip
   * in both and wins over the credentials, so there is nothing to derive.
   */
  // A spread carrying a copy of the header object names the derived Basic header too, when there was one.
  const explicitBefore =
    input.credentials === 'header' ||
    (input.shape === 'empty' && input.authorization) ||
    (input.shape === 'spreadCopiedHeaders' && input.credentials !== 'none');
  const headerSurvives = input.authorization && input.shape !== 'empty';

  if (
    explicitBefore &&
    input.url === 'other' &&
    (input.username || input.password) &&
    input.shape !== 'freshCopiedHeaders' &&
    !headerSurvives
  ) {
    found.push({
      reason: 'got derives no Basic auth once an explicit authorization was in play; gotlike does',
      request: 1,
      header: 'authorization',
      got: undefined,
      gotlike: basic(input.username ? 'u2' : '', input.password ? 'p2' : ''),
    });
  }

  /*
   * One half of `username`/`password` changed beside a new url on the same origin, however the hook hands
   * it over: got keeps the credentials in its url, so the new url drops the half the hook left alone and
   * the changed one goes by itself; gotlike keeps `username`/`password` as options, and the other half
   * stays. A copy of the header object carries the derived header, which wins over both.
   */
  if (
    !ownHeaderObject &&
    input.credentials === 'options' &&
    input.url === 'same' &&
    input.username !== input.password &&
    !input.authorization
  ) {
    found.push({
      reason: 'got drops the half of the credentials a hook left alone beside a new url; gotlike keeps it',
      request: 1,
      header: 'authorization',
      got: input.username ? basic('u2', '') : basic('', 'p2'),
      gotlike: input.username ? basic('u2', 'p') : basic('u', 'p2'),
    });
  }

  return found;
}

/**
 * An object of the hook's own that passes the request's own header object (`retry({url, headers: o.headers})`).
 * got counts every header in it as the hook's, so the caller's cookie and `authorization` go to another origin,
 * and the derived Basic header beats new credentials. gotlike reads the request's header object as handed
 * back, naming nothing - failing towards not sending a credential: on another origin both are stripped and
 * Basic auth is derived from the credentials the hook named, and on the same one new credentials replace the
 * derived header.
 */
function handedBackHeaders(input: Input): Divergence[] {
  const reason =
    "got counts the request's own header object handed back in a new object as the hook's; gotlike as naming nothing";
  const found: Divergence[] = [];
  const crossOrigin = input.url === 'other';
  const namedCredentials = input.username || input.password;
  const sentAuthorization = input.authorization
    ? 'Bearer fresh'
    : input.credentials === 'header'
      ? 'Bearer secret'
      : input.credentials === 'none'
        ? undefined
        : basic('u', 'p');

  if (crossOrigin && input.cookie) {
    found.push({reason, request: 1, header: 'cookie', got: 'sid=1', gotlike: undefined});
  }

  // Written there by the hook, an `authorization` differs from the one sent and is the hook's in both.
  if (input.authorization || input.credentials === 'none') {
    return found;
  }

  let gotlike: string | undefined;

  if (crossOrigin) {
    gotlike = namedCredentials ? basic(input.username ? 'u2' : '', input.password ? 'p2' : '') : undefined;
  } else if (input.credentials === 'header' || !namedCredentials) {
    gotlike = sentAuthorization;
  } else {
    // The half the hook did not name: on the options it stays; from the url's userinfo only while the url does.
    const keeps = input.credentials === 'options' || input.url === 'none';

    gotlike = basic(input.username ? 'u2' : keeps ? 'u' : '', input.password ? 'p2' : keeps ? 'p' : '');
  }

  if (gotlike !== sentAuthorization) {
    found.push({reason, request: 1, header: 'authorization', got: sentAuthorization, gotlike});
  }

  return found;
}

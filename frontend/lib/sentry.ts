import type {
  Breadcrumb,
  ErrorEvent,
  Event,
  ExhaustiveDataCollection,
  init,
} from "@sentry/nextjs";

type SentryInitOptions = Parameters<typeof init>[0];
type TransactionEvent = Parameters<
  NonNullable<SentryInitOptions["beforeSendTransaction"]>
>[0];

export const SENTRY_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 0,
} satisfies ExhaustiveDataCollection;

const REDACTED = "[REDACTED]";
const MAX_SCRUB_DEPTH = 10;

const ALLOWED_REQUEST_HEADERS = new Set([
  "content-type",
  "user-agent",
  "accept",
  "accept-language",
]);

const SENSITIVE_KEY_PARTS = [
  "password",
  "token",
  "secret",
  "authorization",
  "cookie",
  "draftdata",
  "apikey",
  "refresh",
  "otp",
  "cardnumber",
  "accountnumber",
  "balance",
  "amount",
  "email",
  "phone",
  "cvv",
  "pin",
  "iban",
  "cedula",
  "rnc",
  "privatekey",
  "credential",
] as const;

const URL_DATA_KEYS = new Set(["url", "http.url", "url.full", "from", "to"]);
const QUERY_DATA_KEYS = new Set(["url.query", "url.fragment", "http.query"]);

export function parseSampleRate(
  raw: string | undefined,
  fallback: number
): number {
  if (raw === undefined || raw.trim() === "") {
    return fallback;
  }

  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  return Math.min(1, Math.max(0, parsed));
}

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[_-]/g, "");
}

function isSensitiveKey(key: string): boolean {
  const normalized = normalizeKey(key);
  return SENSITIVE_KEY_PARTS.some((part) => normalized.includes(part));
}

function stripUrlQuery(url: string): string {
  return url.split(/[?#]/)[0];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function scrubValue(
  value: unknown,
  seen: WeakSet<object>,
  depth: number
): unknown {
  if (depth > MAX_SCRUB_DEPTH) {
    return REDACTED;
  }

  if (Array.isArray(value)) {
    if (seen.has(value)) {
      return "[Circular]";
    }
    seen.add(value);
    return value.map((item) => scrubValue(item, seen, depth + 1));
  }

  if (isPlainRecord(value)) {
    if (seen.has(value)) {
      return "[Circular]";
    }
    seen.add(value);
    return scrubRecord(value, seen, depth + 1);
  }

  if (typeof value === "object" && value !== null) {
    if (seen.has(value)) {
      return "[Circular]";
    }
    seen.add(value);
  }

  return value;
}

function scrubRecord(
  record: Record<string, unknown>,
  seen: WeakSet<object>,
  depth: number
): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(record)) {
    if (isSensitiveKey(key)) {
      cleaned[key] = REDACTED;
    } else {
      cleaned[key] = scrubValue(val, seen, depth);
    }
  }

  return cleaned;
}

function stripFrameVars(
  frames: Array<{ vars?: Record<string, unknown> }> | undefined
): void {
  if (!frames) {
    return;
  }
  for (const frame of frames) {
    if (frame.vars) {
      delete frame.vars;
    }
  }
}

export function scrubSentryBreadcrumb(
  breadcrumb: Breadcrumb
): Breadcrumb | null {
  const category = breadcrumb.category?.toLowerCase();
  if (
    category === "console" ||
    category === "ui.input" ||
    category === "ui.click" ||
    category === "dom" ||
    category?.startsWith("ui.")
  ) {
    return null;
  }

  if (!breadcrumb.data) {
    return breadcrumb;
  }

  const seen = new WeakSet<object>();
  seen.add(breadcrumb.data);
  const scrubbed = scrubRecord(breadcrumb.data, seen, 1);

  for (const key of Object.keys(scrubbed)) {
    const lower = key.toLowerCase();
    if (QUERY_DATA_KEYS.has(lower)) {
      delete scrubbed[key];
      continue;
    }
    if (URL_DATA_KEYS.has(lower) && typeof scrubbed[key] === "string") {
      scrubbed[key] = stripUrlQuery(scrubbed[key] as string);
    }
  }

  return {
    ...breadcrumb,
    data: scrubbed,
  };
}

function scrubEventBase<T extends Event>(event: T): T {
  if (event.request) {
    delete event.request.data;
    delete event.request.query_string;
    delete event.request.cookies;

    if (typeof event.request.url === "string") {
      event.request.url = stripUrlQuery(event.request.url);
    }

    if (event.request.headers) {
      const cleanedHeaders: Record<string, string> = {};
      for (const [key, value] of Object.entries(event.request.headers)) {
        if (ALLOWED_REQUEST_HEADERS.has(key.toLowerCase())) {
          cleanedHeaders[key] = value;
        }
      }
      if (Object.keys(cleanedHeaders).length > 0) {
        event.request.headers = cleanedHeaders;
      } else {
        delete event.request.headers;
      }
    }
  }

  if (event.user) {
    if (event.user.id !== undefined && event.user.id !== "") {
      event.user = { id: event.user.id };
    } else {
      delete event.user;
    }
  }

  if (event.tags) {
    const cleanedTags: NonNullable<Event["tags"]> = {};
    for (const [key, value] of Object.entries(event.tags)) {
      cleanedTags[key] = isSensitiveKey(key) ? REDACTED : value;
    }
    event.tags = cleanedTags;
  }

  const seen = new WeakSet<object>();

  if (event.extra) {
    seen.add(event.extra);
    event.extra = scrubRecord(event.extra, seen, 1);
  }

  if (event.contexts) {
    seen.add(event.contexts);
    const cleanedContexts: NonNullable<Event["contexts"]> = {};
    for (const [contextKey, contextVal] of Object.entries(event.contexts)) {
      if (isSensitiveKey(contextKey)) {
        cleanedContexts[contextKey] = { value: REDACTED };
      } else if (contextVal && isPlainRecord(contextVal)) {
        if (seen.has(contextVal)) {
          cleanedContexts[contextKey] = { value: "[Circular]" };
        } else {
          seen.add(contextVal);
          cleanedContexts[contextKey] = scrubRecord(contextVal, seen, 1);
        }
      } else {
        cleanedContexts[contextKey] = contextVal;
      }
    }
    event.contexts = cleanedContexts;
  }

  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs
      .map((crumb) => scrubSentryBreadcrumb(crumb))
      .filter((crumb): crumb is Breadcrumb => crumb !== null);
  }

  if (event.exception?.values) {
    for (const exception of event.exception.values) {
      stripFrameVars(exception.stacktrace?.frames);
    }
  }

  if (event.threads?.values) {
    for (const thread of event.threads.values) {
      stripFrameVars(thread.stacktrace?.frames);
    }
  }

  return event;
}

export function scrubSentryEvent(event: ErrorEvent): ErrorEvent {
  return scrubEventBase(event);
}

export function scrubSentryTransaction(
  event: TransactionEvent
): TransactionEvent {
  const cleaned = scrubEventBase(event);

  if (typeof cleaned.transaction === "string" && cleaned.transaction.includes("?")) {
    cleaned.transaction = stripUrlQuery(cleaned.transaction);
  }

  if (cleaned.spans) {
    const seen = new WeakSet<object>();
    for (const span of cleaned.spans) {
      if (typeof span.description === "string" && span.description.includes("?")) {
        span.description = span.description.replace(/(\S+)\?[^\s#]*/g, "$1");
      }

      if (span.data) {
        const cleanedData: typeof span.data = {};
        for (const [key, value] of Object.entries(span.data)) {
          const lower = key.toLowerCase();
          if (QUERY_DATA_KEYS.has(lower)) {
            continue;
          }
          if (isSensitiveKey(key)) {
            cleanedData[key] = REDACTED;
          } else if (URL_DATA_KEYS.has(lower) && typeof value === "string") {
            cleanedData[key] = stripUrlQuery(value);
          } else if (Array.isArray(value)) {
            cleanedData[key] = scrubValue(value, seen, 1) as typeof value;
          } else {
            cleanedData[key] = value;
          }
        }
        span.data = cleanedData;
      }
    }
  }

  return cleaned;
}

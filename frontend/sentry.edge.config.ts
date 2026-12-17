import * as Sentry from "@sentry/nextjs";
import {
  parseSampleRate,
  scrubSentryBreadcrumb,
  scrubSentryEvent,
  scrubSentryTransaction,
  SENTRY_DATA_COLLECTION,
} from "./lib/sentry";

const dsn = (
  process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN
)?.trim();

if (dsn) {
  Sentry.init({
    dsn,
    dataCollection: SENTRY_DATA_COLLECTION,
    tracesSampleRate: parseSampleRate(
      process.env.SENTRY_TRACES_SAMPLE_RATE,
      0.05
    ),
    beforeBreadcrumb: scrubSentryBreadcrumb,
    beforeSend: (event) => scrubSentryEvent(event),
    beforeSendTransaction: (event) => scrubSentryTransaction(event),
  });
}

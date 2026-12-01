import type { Instrumentation } from "next";
import { toErrorEvent, webhookUrl } from "@/lib/observability/error-event";

/**
 * Server errors (Group 1 item 23): one redacted line in the server log always; also a POST to ERROR_WEBHOOK_URL when set
 * (any error tracker or a Slack/Discord webhook). Never throws, never waits more than 3 seconds.
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  try {
    const event = toErrorEvent(err, request, context, process.env);
    console.error(`[studojob-error] ${JSON.stringify(event)}`);
    const url = webhookUrl(process.env);
    if (url) {
      await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(event), signal: AbortSignal.timeout(3000) });
    }
  } catch {
    /* reporting an error must never cause another one */
  }
};

/**
 * image-read-rule-inject — inject a length-control rule into the request when
 * the last message is a read tool result containing an image.
 *
 * Uses the `context` hook: the injected text is request-only (not written to
 * the session). No thinking-level changes, no system/session mutations.
 */
import { appendFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const DEFAULT_RULE =
	"OUTPUT RULE for this image turn: Think step-by-step, but be extremely concise. " +
	"Keep the entire thinking under 100 Chinese characters. Do not restate the question, " +
	"do not re-verify, do not use 'wait' or 'actually', and stop as soon as you have the answer.";

const RULE = (() => {
	const v = process.env.IMAGE_READ_RULE;
	return v && v.trim() ? v : DEFAULT_RULE;
})();

const LOG_PATH = process.env.IMAGE_READ_RULE_LOG; // unset = no IO
const DISABLED = process.env.IMAGE_READ_RULE_DISABLE === "1";

function log(entry: Record<string, unknown>): void {
	if (!LOG_PATH) return;
	try {
		appendFileSync(LOG_PATH, JSON.stringify({ ts: Date.now(), ...entry }) + "\n");
	} catch {
		/* observability must not break the request */
	}
}

export default function (pi: ExtensionAPI) {
	pi.on("context", async (event: any) => {
		try {
			if (DISABLED) return;
			const messages = Array.isArray(event?.messages) ? event.messages : [];
			const last = messages[messages.length - 1];
			if (!last || last.role !== "toolResult") return;
			if (last.toolName !== "read") return;
			if (last.isError) return;

			const content = Array.isArray(last.content) ? last.content : [];
			if (!content.some((b: any) => b?.type === "image")) return;

			const injected = {
				...last,
				content: [...content, { type: "text", text: RULE }],
			};
			log({
				event: "inject",
				toolName: last.toolName,
				toolCallId: last.toolCallId,
				types: content.map((b: any) => b?.type),
			});
			return { messages: [...messages.slice(0, -1), injected] };
		} catch (err) {
			log({ event: "error", error: err instanceof Error ? err.message : String(err) });
			return undefined;
		}
	});
}

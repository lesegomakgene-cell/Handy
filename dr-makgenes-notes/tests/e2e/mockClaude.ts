import type { Page, Route } from "@playwright/test";

/** Canned interpreter output, keyed by the line being translated. */
export const TRANSLATIONS: Record<string, string> = {
  "Ngiphethwe yikhanda nemfiva kusukela izolo.":
    "I have had a headache and a fever since yesterday.",
  "Ngiyakhwehlela futhi.": "I am also coughing.",
  "Do you have chest pain?": "Ingabe unobuhlungu esifubeni?",
  "Take paracetamol 1g three times a day and come back in 3 days.":
    "Phuza i-paracetamol 1g kathathu ngosuku bese ubuya ezinsukwini ezi-3.",
};

export const AI_NOTE = {
  chiefComplaint: "Headache and fever for 1 day",
  historyOfPresentingIllness:
    "1-day history of headache and fever with cough. No chest pain.",
  pertinentNegatives: ["No chest pain"],
  pastHistory: "",
  medications: [],
  allergies: [],
  socialHistory: "",
  vitals: [],
  examination: "Telehealth: not examined.",
  assessment: "Suggested: acute upper respiratory tract infection",
  differentials: ["Influenza"],
  icd10: [
    {
      code: "J06.9",
      description: "Acute upper respiratory infection, unspecified",
    },
  ],
  plan: "Paracetamol 1g tds. Review in 3 days.",
  prescriptions: ["Paracetamol 1g PO tds x 3 days"],
  investigations: [],
  referrals: [],
  followUp: "Review in 3 days",
  redFlags: [],
  patientInstructionsEn:
    "Take paracetamol 1g three times a day. Come back in 3 days.",
  patientInstructionsTranslated:
    "Phuza i-paracetamol 1g kathathu ngosuku. Buya ezinsukwini ezi-3.",
};

function sse(
  blocks: (
    | { type: "text"; text: string }
    | { type: "tool_use"; id: string; name: string; input: unknown }
  )[],
  stop: string,
): string {
  const ev = (name: string, data: unknown) =>
    `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
  let out = ev("message_start", {
    type: "message_start",
    message: {
      id: "msg_test",
      type: "message",
      role: "assistant",
      model: "claude-opus-5-5",
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 1 },
    },
  });
  blocks.forEach((b, index) => {
    if (b.type === "text") {
      out += ev("content_block_start", {
        type: "content_block_start",
        index,
        content_block: { type: "text", text: "" },
      });
      out += ev("content_block_delta", {
        type: "content_block_delta",
        index,
        delta: { type: "text_delta", text: b.text },
      });
    } else {
      out += ev("content_block_start", {
        type: "content_block_start",
        index,
        content_block: { type: "tool_use", id: b.id, name: b.name, input: {} },
      });
      out += ev("content_block_delta", {
        type: "content_block_delta",
        index,
        delta: {
          type: "input_json_delta",
          partial_json: JSON.stringify(b.input),
        },
      });
    }
    out += ev("content_block_stop", { type: "content_block_stop", index });
  });
  out += ev("message_delta", {
    type: "message_delta",
    delta: { stop_reason: stop, stop_sequence: null },
    usage: { output_tokens: 20 },
  });
  out += ev("message_stop", { type: "message_stop" });
  return out;
}

export interface ClaudeLog {
  requests: Record<string, unknown>[];
  /** Where each call went, and the key it carried. */
  calls: { url: string; key: string }[];
}

export interface MockOptions {
  /** Answer 400 invalid_request_error when this returns a message, as the API does for a parameter it rejects. */
  reject?: (body: Record<string, any>) => string | null;
}

export async function mockClaude(
  page: Page,
  opts: MockOptions = {},
): Promise<ClaudeLog> {
  const log: ClaudeLog = { requests: [], calls: [] };
  const handler = async (route: Route) => {
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "POST",
        },
      });
      return;
    }
    const body = route.request().postDataJSON() as Record<string, any>;
    log.requests.push(body);
    log.calls.push({
      url: route.request().url(),
      // The SDK sends its key either way.
      key:
        route.request().headers()["x-api-key"] ??
        route
          .request()
          .headers()
          ["authorization"]?.replace(/^Bearer /, "") ??
        "",
    });
    const rejected = opts.reject?.(body);
    if (rejected) {
      await route.fulfill({
        status: 400,
        headers: {
          "access-control-allow-origin": "*",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          type: "error",
          error: { type: "invalid_request_error", message: rejected },
        }),
      });
      return;
    }
    // Structured output, or (plain requests) the schema given in the instructions.
    const systemText =
      typeof body.system === "string"
        ? body.system
        : JSON.stringify(body.system ?? "");
    const inPrompt = systemText.match(/JSON_SCHEMA: (\{.*\})\s*$/s)?.[1];
    const props =
      body.output_config?.format?.schema?.properties ??
      (inPrompt ? JSON.parse(inPrompt).properties : {});
    const user = JSON.stringify(body.messages);
    let payload: string;
    if (props.translation) {
      const content: string = body.messages[0].content;
      const line = content.split("Line to translate:\n")[1].trim();
      payload = sse(
        [
          {
            type: "text",
            text: JSON.stringify({
              translation: TRANSLATIONS[line] ?? `[translated] ${line}`,
              flags: line.includes("khanda")
                ? ["“Ikhanda” can mean head or headache; confirm."]
                : [],
            }),
          },
        ],
        "end_turn",
      );
    } else if (props.chiefComplaint) {
      payload = sse(
        [{ type: "text", text: JSON.stringify(AI_NOTE) }],
        "end_turn",
      );
    } else if (body.tools) {
      const answeredTool = user.includes("tool_result");
      payload = answeredTool
        ? sse(
            [{ type: "text", text: "I saved a sick note for today." }],
            "end_turn",
          )
        : sse(
            [
              {
                type: "tool_use",
                id: "toolu_1",
                name: "save_document",
                input: {
                  kind: "sick-note",
                  title: "Sick note",
                  body: "MEDICAL CERTIFICATE\n\n[patient name] (ID [ID number]) is unfit for work on [date].",
                },
              },
            ],
            "tool_use",
          );
    } else {
      payload = sse([{ type: "text", text: "ok" }], "end_turn");
    }
    await route.fulfill({
      status: 200,
      headers: {
        "content-type": "text/event-stream",
        "access-control-allow-origin": "*",
      },
      body: payload,
    });
  };
  await page.route("https://api.anthropic.com/**", handler);
  // The website's hosted Claude, which forwards to the same API.
  await page.route("**/api/anthropic/**", handler);
  return log;
}

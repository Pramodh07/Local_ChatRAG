import { createServer } from "node:http";

const port = Number(process.env.MOCK_OLLAMA_PORT ?? 11434);
const host = process.env.MOCK_OLLAMA_HOST ?? "0.0.0.0";
const modelName = "atlas-demo:latest";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function answerFor(messages) {
  const lastUser = [...messages].reverse().find((message) => message.role === "user");
  const prompt = typeof lastUser?.content === "string" ? lastUser.content.trim() : "";
  const lower = prompt.toLowerCase();

  if (lower.includes("citation") || lower.includes("source")) {
    return [
      "Citations keep every answer **verifiable**.",
      "",
      "Atlas matches your question against owner-scoped document chunks, sends the top passages to the model, and links each claim to its source.",
      "",
      "Open the **Sources** panel to inspect excerpts, relevance, and document names before acting on an answer.",
    ].join("\n");
  }

  if (lower.includes("atlas") || lower.includes("what can")) {
    return [
      "Atlas turns documents into **grounded, searchable answers**.",
      "",
      "**Core workflow**",
      "- Upload PDF, TXT, or Markdown files into a private knowledge base.",
      "- A scheduled worker extracts text, chunks it, and creates embeddings.",
      "- Ask a question and receive a streamed answer with citations you can open and verify.",
      "",
      "**Built for everyday use**",
      "- Incremental conversation saves keep multi-tab chats in sync.",
      "- One-click themes switch between light and dark surfaces.",
      "- OpenAI, Anthropic, Gemini, and Ollama are available as answer providers.",
    ].join("\n");
  }

  if (lower.includes("privacy") || lower.includes("security")) {
    return [
      "Atlas keeps your data **owner-scoped by default**.",
      "",
      "1. Row-level security protects documents, chunks, jobs, conversations, and messages.",
      "2. Uploads live in a private Storage bucket addressed by owner, document, and version.",
      "3. Provider credentials stay in server environment variables and never reach the browser.",
      "",
      "For production, verify RLS and cron behavior against a hosted Supabase project before launch.",
    ].join("\n");
  }

  return [
    `Here is a concise overview of **${prompt || "your question"}**:`,
    "",
    "- **Grounded** — answers are tied to the passages Atlas retrieves.",
    "- **Streamed** — responses arrive token by token with a stop control.",
    "- **Saved** — conversations persist incrementally as you chat.",
    "",
    "Ask a follow-up and I can go deeper on any point.",
  ].join("\n");
}

function splitIntoChunks(text) {
  // Keep whitespace so the reassembled stream matches the full answer.
  return text.match(/\S+\s*|\s+/g) ?? [];
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        reject(new Error("Request body is too large."));
        request.destroy();
      }
    });
    request.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(error);
      }
    });
    request.on("error", reject);
  });
}

function sendJson(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  response.end(body);
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");

    if (request.method === "GET" && url.pathname === "/api/tags") {
      sendJson(response, 200, {
        models: [
          {
            name: modelName,
            model: modelName,
            modified_at: "2026-01-01T00:00:00.000Z",
            size: 1024,
            digest: "atlas-demo",
            details: { family: "demo", parameter_size: "0B", quantization_level: "none" },
          },
        ],
      });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/chat") {
      const body = await readJsonBody(request);
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const answer = answerFor(messages);
      const chunks = splitIntoChunks(answer);

      if (body.stream === false) {
        sendJson(response, 200, {
          model: body.model ?? modelName,
          created_at: new Date().toISOString(),
          message: { role: "assistant", content: answer },
          done: true,
          done_reason: "stop",
          prompt_eval_count: Math.max(12, JSON.stringify(messages).length >> 2),
          eval_count: Math.max(12, answer.length >> 2),
        });
        return;
      }

      response.writeHead(200, {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
      });
      let aborted = false;
      request.on("close", () => {
        aborted = true;
      });

      for (const chunk of chunks) {
        if (aborted) return;
        response.write(
          `${JSON.stringify({
            model: body.model ?? modelName,
            created_at: new Date().toISOString(),
            message: { role: "assistant", content: chunk },
            done: false,
          })}\n`,
        );
        await sleep(28);
      }

      if (aborted) return;
      response.write(
        `${JSON.stringify({
          model: body.model ?? modelName,
          created_at: new Date().toISOString(),
          message: { role: "assistant", content: "" },
          done: true,
          done_reason: "stop",
          prompt_eval_count: Math.max(12, JSON.stringify(messages).length >> 2),
          eval_count: Math.max(12, answer.length >> 2),
        })}\n`,
      );
      response.end();
      return;
    }

    if (request.method === "GET" && url.pathname === "/") {
      sendJson(response, 200, { status: "ok", service: "atlas-mock-ollama" });
      return;
    }

    sendJson(response, 404, { error: "Not found" });
  } catch (error) {
    sendJson(response, 500, {
      error: error instanceof Error ? error.message : "Mock Ollama server error",
    });
  }
});

server.listen(port, host, () => {
  console.log(`Mock Ollama listening on http://${host}:${port}`);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1_000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

// Generates copy-pasteable code samples for the playground "Code Sample" tabs.
import { apiBase } from './api.js';

const qs = (params) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || v === false) continue;
    for (const item of [].concat(v)) s.append(k, String(item));
  }
  const str = s.toString();
  return str ? `?${str}` : '';
};

export function listenSamples(params, { url } = {}) {
  const base = apiBase();
  const full = `${base}/v1/listen${qs(params)}`;
  const audioUrl = url || 'https://example.com/audio.wav';
  return {
    cURL: url
      ? `curl -X POST "${full}" \\\n  -H "Authorization: Token $CUEGRAM_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"url": "${audioUrl}"}'`
      : `curl -X POST "${full}" \\\n  -H "Authorization: Token $CUEGRAM_API_KEY" \\\n  -H "Content-Type: audio/wav" \\\n  --data-binary @audio.wav`,
    Python: `import os, requests

response = requests.post(
    "${base}/v1/listen",
    params=${pyDict(params)},
    headers={"Authorization": f"Token {os.environ['CUEGRAM_API_KEY']}", "Content-Type": "audio/wav"},
    data=open("audio.wav", "rb"),
)
result = response.json()
print(result["results"]["channels"][0]["alternatives"][0]["transcript"])`,
    JavaScript: `import fs from "node:fs";

const params = new URLSearchParams(${JSON.stringify(stringify(params))});
const res = await fetch(\`${base}/v1/listen?\${params}\`, {
  method: "POST",
  headers: { Authorization: \`Token \${process.env.CUEGRAM_API_KEY}\`, "Content-Type": "audio/wav" },
  body: fs.readFileSync("audio.wav"),
});
const result = await res.json();
console.log(result.results.channels[0].alternatives[0].transcript);`,
  };
}

export function streamingSamples(params) {
  const base = apiBase().replace(/^http/, 'ws');
  return {
    JavaScript: `import WebSocket from "ws";

const ws = new WebSocket("${base}/v1/listen${qs(params)}", {
  headers: { Authorization: \`Token \${process.env.CUEGRAM_API_KEY}\` },
});

ws.on("open", () => {
  // Send raw audio chunks (here: 16 kHz linear16 PCM) as binary frames.
  microphone.on("data", (chunk) => ws.send(chunk));
});

ws.on("message", (data) => {
  const msg = JSON.parse(data);
  if (msg.type === "Results") {
    const text = msg.channel.alternatives[0].transcript;
    if (text) console.log(msg.is_final ? "final:" : "interim:", text);
  }
});

// Keep idle connections open, and flush the last words when done:
// ws.send(JSON.stringify({ type: "KeepAlive" }));
// ws.send(JSON.stringify({ type: "CloseStream" }));`,
    Browser: `const key = await getTemporaryKey(); // POST /v1/auth/grant from your backend
const ws = new WebSocket("${base}/v1/listen${qs(params)}", ["token", key]);
ws.onmessage = (e) => {
  const msg = JSON.parse(e.data);
  if (msg.type === "Results") console.log(msg.channel.alternatives[0].transcript);
};`,
    Python: `import asyncio, json, os, websockets

async def main():
    url = "${base}/v1/listen${qs(params)}"
    headers = {"Authorization": f"Token {os.environ['CUEGRAM_API_KEY']}"}
    async with websockets.connect(url, additional_headers=headers) as ws:
        async def send():
            with open("audio.raw", "rb") as f:
                while chunk := f.read(3200):
                    await ws.send(chunk)
                    await asyncio.sleep(0.1)
            await ws.send(json.dumps({"type": "CloseStream"}))
        asyncio.create_task(send())
        async for message in ws:
            msg = json.loads(message)
            if msg["type"] == "Results" and msg["is_final"]:
                print(msg["channel"]["alternatives"][0]["transcript"])

asyncio.run(main())`,
  };
}

export function speakSamples(params, text) {
  const base = apiBase();
  const body = JSON.stringify({ text });
  return {
    cURL: `curl -X POST "${base}/v1/speak${qs(params)}" \\\n  -H "Authorization: Token $CUEGRAM_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '${body.replace(/'/g, "'\\''")}' \\\n  --output speech.mp3`,
    Python: `import os, requests

response = requests.post(
    "${base}/v1/speak",
    params=${pyDict(params)},
    headers={"Authorization": f"Token {os.environ['CUEGRAM_API_KEY']}"},
    json={"text": ${JSON.stringify(text)}},
)
open("speech.mp3", "wb").write(response.content)`,
    JavaScript: `import fs from "node:fs";

const res = await fetch("${base}/v1/speak${qs(params)}", {
  method: "POST",
  headers: { Authorization: \`Token \${process.env.CUEGRAM_API_KEY}\`, "Content-Type": "application/json" },
  body: JSON.stringify({ text: ${JSON.stringify(text)} }),
});
fs.writeFileSync("speech.mp3", Buffer.from(await res.arrayBuffer()));`,
  };
}

export function readSamples(params, text) {
  const base = apiBase();
  return {
    cURL: `curl -X POST "${base}/v1/read${qs(params)}" \\\n  -H "Authorization: Token $CUEGRAM_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify({ text: text.slice(0, 120) + (text.length > 120 ? '…' : '') }).replace(/'/g, "'\\''")}'`,
    Python: `import os, requests

response = requests.post(
    "${base}/v1/read",
    params=${pyDict(params)},
    headers={"Authorization": f"Token {os.environ['CUEGRAM_API_KEY']}"},
    json={"text": open("conversation.txt").read()},
)
print(response.json()["results"])`,
    JavaScript: `const res = await fetch("${base}/v1/read${qs(params)}", {
  method: "POST",
  headers: { Authorization: \`Token \${process.env.CUEGRAM_API_KEY}\`, "Content-Type": "application/json" },
  body: JSON.stringify({ text }),
});
console.log((await res.json()).results);`,
  };
}

export function agentSamples(settings) {
  const base = apiBase().replace(/^http/, 'ws');
  return {
    JavaScript: `import WebSocket from "ws";

const ws = new WebSocket("${base}/v1/agent/converse", {
  headers: { Authorization: \`Token \${process.env.CUEGRAM_API_KEY}\` },
});

const settings = ${JSON.stringify(settings, null, 2)};

ws.on("message", (data, isBinary) => {
  if (isBinary) return speaker.write(data); // linear16 audio from the agent
  const msg = JSON.parse(data);
  switch (msg.type) {
    case "Welcome": ws.send(JSON.stringify(settings)); break;
    case "SettingsApplied": microphone.on("data", (pcm) => ws.send(pcm)); break;
    case "ConversationText": console.log(\`\${msg.role}: \${msg.content}\`); break;
    case "UserStartedSpeaking": speaker.clear(); break; // barge-in
    case "FunctionCallRequest":
      for (const fn of msg.functions) {
        const result = runMyFunction(fn.name, JSON.parse(fn.arguments));
        ws.send(JSON.stringify({ type: "FunctionCallResponse", id: fn.id, name: fn.name, content: JSON.stringify(result) }));
      }
      break;
  }
});

setInterval(() => ws.send(JSON.stringify({ type: "KeepAlive" })), 8000);`,
  };
}

function stringify(params) {
  const out = {};
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '' && v !== false) out[k] = Array.isArray(v) ? v.join(',') : String(v);
  return out;
}

function pyDict(params) {
  const entries = Object.entries(stringify(params)).map(([k, v]) => `"${k}": ${JSON.stringify(v)}`);
  return `{${entries.join(', ')}}`;
}

const providerLogos = new Map(Object.entries({
  strata: "qwen-color",
  opencode: "opencode",
  anthropic: "claude-color",
  "claude-code": "claude-color",
  chatgpt: "openai",
  openai: "openai",
  openrouter: "openrouter",
  huggingface: "huggingface-color",
  azure: "azure-color",
  antigravity: "antigravity-color",
  gemini: "gemini-color",
  "grok-build": "xai",
  copilot: "githubcopilot",
  groq: "groq",
  lmstudio: "lmstudio",
  ollama: "ollama",
  zcode: "zai",
}));

// [local SVG, publisher namespaces, family aliases for bare IDs and gateway names]
const brands = [
  ["zai", "z-ai zai zai-org zhipu zhipuai bigmodel zcode", "glm(?:-?v)?|chatglm|autoglm|codegeex|cogview|cogvideo|z[.-]?ai|zhipu(?:ai)?|zcode"],
  ["hunyuan-color", "hunyuan tencent tencent-hunyuan", "hy[234](?:flash)?|hy-mt|hunyuan|tencent"],
  ["nvidia-color", "nvidia", "nemotron|nvidia"],
  ["gemma-color", "", "(?:code|shield|recurrent|pali|data|med|tx|function|t5)?gemma"],
  ["muse-color", "", "muse-(?:spark|glimmer|ember|wonder)"],
  ["claude-color", "anthropic", "claude|anthropic"],
  ["openai", "openai chatgpt", "gpt|chatgpt|codex|openai|o[1-9]|whisper|dall-e|sora"],
  ["gemini-color", "google gemini", "gemini|imagen|veo|lyria"],
  ["qwen-color", "qwen alibaba alibabacloud", "qwen|qwq|qvq|tongyi|wan[2-9]"],
  ["deepseek-color", "deepseek deepseek-ai", "deepseek"],
  ["mistral-color", "mistralai mistral", "mistral|magistral|ministral|mixtral|codestral|devstral|voxtral|pixtral|mathstral"],
  ["meta-color", "meta meta-llama", "llama|meta-llama"],
  ["xai", "x-ai xai", "grok|x-ai|xai"],
  ["kimi-color", "moonshotai moonshot", "kimi|moonshot(?:ai)?"],
  ["minimax-color", "minimax", "minimax|abab|hailuo"],
  ["baidu-color", "baidu", "ernie"],
  ["cohere-color", "cohere cohereforai", "command-(?:a|r)|aya|cohere"],
  ["nova-color", "amazon amazon-nova", "nova-(?:lite|micro|pro|premier|canvas|reel|sonic|[0-9])|amazon-nova"],
  ["bytedance-color", "bytedance-seed bytedance", "seed(?:ance|ream)?|ui-tars"],
  ["doubao-color", "doubao", "doubao"],
  ["perplexity-color", "perplexity", "sonar|perplexity"],
  ["stepfun-color", "stepfun", "stepfun|step-[0-9]"],
  ["ling-color", "inclusionai", "ling|ring|ming"],
  ["xiaomimimo", "xiaomi xiaomimimo", "mimo"],
  ["upstage-color", "upstage", "solar-(?:pro|mini)"],
  ["sakana-color", "sakana sakanaai", "sakana|fugu"],
  ["liquid", "liquid liquidai", "lfm"],
  ["morph-color", "morph", "morph"],
  ["reka", "reka rekaai", "reka"],
  ["perceptron", "perceptron", "perceptron"],
  ["reflection-color", "reflection", "reflection|beam-1"],
  ["nousresearch", "nousresearch", "hermes|nousresearch"],
  ["dolphin", "cognitivecomputations", "dolphin"],
  ["fireworks-color", "fireworks fireworks-ai", "fireworks"],
  ["microsoft-color", "microsoft", "phi|mai-"],
  ["ibm", "ibm ibm-granite", "granite"],
  ["longcat-color", "meituan longcat", "longcat"],
  ["ai2-color", "allenai ai2", "olmo|molmo|tulu"],
  ["ai21", "ai21 ai21labs", "jamba|ai21"],
  ["arcee-color", "arcee-ai arcee", "trinity|arcee"],
  ["baichuan-color", "baichuan baichuan-inc", "baichuan"],
  ["yi-color", "01-ai", "yi"],
  ["internlm-color", "internlm", "internlm|internvl"],
  ["sensenova-color", "sensetime sensenova", "sensenova|sensechat"],
  ["spark-color", "iflytek", "sparkdesk|spark-max|spark-lite"],
  ["bfl", "black-forest-labs bfl", "flux"],
  ["stability-color", "stabilityai stability", "stable-diffusion|sdxl|stable-audio"],
  ["kling-color", "kuaishou kling", "kling|kolors"],
  ["kwaikat", "kwaikat", "kat-coder|kwaikat"],
  ["ideogram", "ideogram", "ideogram"],
  ["midjourney", "midjourney", "midjourney"],
  ["runway", "runway runwayml", "runway|gen-[34]-turbo"],
  ["luma-color", "luma lumalabs", "ray-[23]|lumalabs"],
  ["pika", "pika", "pika"],
  ["recraft", "recraft", "recraft"],
  ["reve", "reve", "reve"],
  ["elevenlabs", "elevenlabs", "elevenlabs|eleven-v[23]"],
  ["suno", "suno", "suno"],
  ["voyage-color", "voyage voyageai", "voyage"],
  ["jina", "jina jinaai", "jina"],
  ["tii-color", "tii tiiuae", "falcon"],
  ["rwkv-color", "rwkv", "rwkv"],
  ["aionlabs-color","aion-labs aionlabs","aion"],
  ["relace","relace","relace"],
  ["typesafeai","typesafe typesafeai","jev"],
  ["inference","inference inference-net","schematron"],
  ["thinkingmachines","thinkingmachines thinking-machines","inkling"],
  ["writer","writer","palmyra"],
  ["moondream","moondream","moondream"],
  ["openrouter", "openrouter", ""],
];

const publishers = new Map(brands.flatMap(([logo, names]) => names ? names.split(" ").map(name => [name, logo]) : []));
const families = brands.flatMap(([logo, , names]) => names
  ? [[new RegExp("(?:^|[\\s_.:-])(?:" + names + ")(?=$|[\\d\\s_.:-])", "u"), logo]]
  : []);
const rasterLogos = new Set(["thinkingmachines", "writer", "moondream"]);
const monochrome = new Set([
  "opencode", "openai", "openrouter", "lmstudio", "ollama", "groq", "xai",
  "writer", "githubcopilot",
  ...brands.flatMap(([logo]) => logo.endsWith("-color") || rasterLogos.has(logo) ? [] : [logo]),
]);

export function isWorkBuddyConnection(provider, connectionName) {
  return provider === "custom" && typeof connectionName === "string" &&
    /^work[\s_-]*buddy(?:\b|$)/i.test(connectionName.trim());
}

export function resolveModelLogo(provider, model, connectionName) {
  const source = typeof provider === "string" ? provider.trim().toLowerCase() : "";
  if (isWorkBuddyConnection(source, connectionName)) {
    return { slug: "workbuddy-color", extension: "svg", monochrome: false };
  }
  const parts = typeof model === "string" ? model.trim().toLowerCase().split("/") : [];
  const id = parts.at(-1) || "";
  const publisher = publishers.get(parts.at(-2)?.replace(/^~/, ""));
  const family = families.find(([pattern]) => pattern.test(id))?.[1];
  const product = (publisher === "gemini-color" && family === "gemma-color")
    || (publisher === "meta-color" && family === "muse-color")
    || (publisher === "bytedance-color" && family === "doubao-color");
  const slug = (product ? family : publisher || family) || providerLogos.get(source) || publishers.get(source);
  return slug ? { slug, extension: rasterLogos.has(slug) ? "png" : "svg", monochrome: monochrome.has(slug) } : null;
}

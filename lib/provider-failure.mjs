// Recognize status-only provider notices, never a discussion or quotation of one.
export function providerReplyFailure(reply, provider = "Model provider") {
  if (typeof reply !== "string" || reply.length > 1024) return null;
  let text = reply.trim();
  if (text.startsWith("{")) {
    try { const envelope = JSON.parse(text); if (Object.keys(envelope).length === 1 && typeof envelope.answer === "string") text = envelope.answer.trim(); } catch { return null; }
  }
  const quota = /^(?:⚠\uFE0F?\s*)?Individual quota reached\.\s*Please upgrade your subscription to increase your limits\.(?:\s*Resets in [^\r\n]{1,120})?$/i;
  if (!quota.test(text)) return null;
  return { code: "quota_exceeded", message: (provider === "antigravity" ? "Antigravity" : "The selected provider") + " reported that its account quota is exhausted. Wait for the quota to reset or choose another model." };
}

export function providerHttpError(status, detail = "") {
  let message = "Check the selected model, credentials, usage limits, or tool support.";
  // Return only known classifications. Never echo raw upstream bodies, prompts or credentials.
  if (/surrogates? not allowed|unpaired surrogate|can't encode character|invalid unicode|invalid utf-?8/i.test(detail)) message = "The provider rejected invalid Unicode in the request.";
  else if (/context (?:window|length)|maximum context|too many tokens|prompt.{0,60}(?:too long|exceed)/i.test(detail)) message = "The request exceeds the selected model's context window. Shorten the supplied context or use a larger context model.";
  else if (status === 401 || status === 403) message = "The provider rejected the connection credentials or model permissions.";
  else if (status === 429) message = "The provider reported a usage or rate limit. Wait or choose another model.";
  else if (/(?:does not|doesn't|do not) support.{0,30}(?:tools|function calling)|unsupported.{0,25}(?:tool|function)|no endpoints found that support tool use/i.test(detail)) message = "The selected endpoint does not support tool calling.";
  else if ([400, 422].includes(status) && /\bcontent_policy_violation\b|\bcontent_blocked\b/i.test(detail)) message = "The provider rejected the request under its content policy. Review the current request or choose another model.";
  else if ([400, 422].includes(status) && /"code"\s*:\s*(?:"11128"|11128)(?=\s*[,}])/i.test(detail)) message = "The upstream gateway rejected this request (code 11128).";
  else if ([400, 422].includes(status) && /tool_call_id|tool call (?:id|result|sequence)|tool message.*(?:invalid|missing|must|preced)/i.test(detail)) message = "The endpoint rejected the tool-call history for this step.";
  else if (status === 400) message = "The endpoint rejected this request without a recognized explanation. Check Activity for results from earlier steps.";
  else if (status === 503) message = "The model provider is temporarily unavailable.";
  return "Model provider returned HTTP " + status + ". " + message;
}
export async function openGoogleSession(runtime, system) {
  const appended = Boolean(system && runtime.init.agentCapabilities?._meta?.antigravity?.systemPrompt?.append);
  const base = {cwd: runtime.cwd, mcpServers: []};
  try {
    const session = await runtime.rpc.call('session/new', {...base, ...(appended ? {_meta: {antigravity: {systemPrompt: {append: system}}}} : {})});
    return {...session, gemBotSystemAppended: appended};
  } catch (error) {
    const incompatibleAppend = appended && (error.rpc?.code === -32602 || error.rpc?.code === -32603 && /^Failed to start Antigravity conversation\.?$/i.test(error.rpc?.message || ''));
    if (!incompatibleAppend) throw error;
    // Some CLI builds advertise append support but reject session creation with it.
    // Keep the instructions in session/prompt instead; never retry the model turn.
    const session = await runtime.rpc.call('session/new', base);
    return {...session, gemBotSystemAppended: false};
  }
}

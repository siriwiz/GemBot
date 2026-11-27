import {defaultPrismAvatar, normalizePrismAvatar} from './prism-avatar.mjs';

// Product defaults matched to the owner's approved Dev Preview appearance.
const appearances = {
  prism: ['gembot-facet', '#8b5cf6', '#0f0a1f', 'purple'],
  builder: ['emerald', '#3b82f6', '#061024', 'blue'],
  research: ['shield', '#10b981', '#031710', 'mint'],
  creative: ['heart', '#ec4899', '#1c0612', 'rose'],
  reviewer: ['bubble', '#f59e0b', '#1a1002', 'orange'],
  qa: ['hexagon', '#f04763', '#1c050b', 'red'],
  pentest: ['lotus', '#8f6ce0', '#1c0612', 'indigo'],
};
export function defaultAgentAppearance(id) {
  const values = appearances[id];
  if (!values) return {};
  const [shape, primary, eyes, color] = values;
  return {appearanceVersion: 1, avatarMode: 'prism', color, prismAvatar: {...defaultPrismAvatar, shape, primary, eyes, shimmer: true}};
}
export function migrateDefaultAgentAppearance(agent) {
  if (!appearances[agent.id]) return agent;
  const handle = agent.id === 'prism' && agent.handle === 'prism' ? 'gem' : agent.handle;
  if ((agent.appearanceVersion || 0) >= 1) return {...agent, handle};
  const missing = !agent.avatar && !normalizePrismAvatar(agent.prismAvatar) && agent.avatarMode !== 'icon' && agent.avatarMode !== 'image';
  return {...agent, ...(missing ? defaultAgentAppearance(agent.id) : {appearanceVersion: 1}), handle};
}
export function defaultAgentName(agent) {
  return agent.id === 'prism' && ['Prism Assistant', 'GemBot Assistant', 'Gem Assistant'].includes(agent.name) ? 'Gem' : agent.name;
}

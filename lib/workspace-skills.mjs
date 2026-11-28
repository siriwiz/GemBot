export function skillMetadata(content) {
  const header = String(content || "").slice(0, 5000);
  const frontmatter = /^\uFEFF?---[\t ]*\r?\n([\s\S]*?)\r?\n---[\t ]*(?:\r?\n|$)/u.exec(header)?.[1] || "";
  const name = /^name:[\t ]*(.+)$/m.exec(frontmatter)?.[1]?.trim().replace(/^["']|["']$/g, "") || "";
  const description = /^description:[\t ]*(.+)$/m.exec(frontmatter)?.[1]?.trim().replace(/^["']|["']$/g, "") ||
    /^##[\t ]+Use when[\t ]*\r?\n\s*([^\r\n]+)/mi.exec(header)?.[1]?.trim() || "";
  const tagsField = /^tags:[\t ]*(.*)$/m.exec(frontmatter)?.[1]?.trim();
  const inlineTags = /^\*\*GemBot tags\*\*[\t ]+`([^`\r\n]+)`/mi.exec(header)?.[1];
  const tags = tagsField?.replace(/[[\]"']/g, "") || inlineTags || "";
  return { name, tags, description };
}

export function skillCatalog(skills = [], preferredIds = []) {
  const preferred = new Set(Array.isArray(preferredIds) ? preferredIds : []);
  return skills.filter(skill => skill?.enabled && typeof skill.id === "string" && typeof skill.title === "string" &&
    typeof skill.content === "string" && skill.content.trim())
    .map(skill => {
      const metadata = skillMetadata(skill.content);
      return {
        id: skill.id,
        title: skill.title.slice(0, 100),
        ...((skill.description || metadata.description) ? { useWhen: String(skill.description || metadata.description).slice(0, 180) } : {}),
        ...((skill.tags || metadata.tags) ? { tags: String(skill.tags || metadata.tags).slice(0, 100) } : {}),
        ...(preferred.has(skill.id) ? { preferred: true } : {}),
      };
    });
}

export function skillSlug(title) {
  return String(title || "").normalize("NFKC").toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
}

export function skillRequest(text) {
  const match = /^\s*(?:@[\p{L}\p{M}\p{N}_-]+[\t ]*[:,：]?[\t ]+)?\/skill(?=\s|$)(?:[\t ]+([\p{L}\p{M}\p{N}_-]+)(?:[\t ]+|\r?\n|$)([\s\S]*))?/iu.exec(String(text || ""));
  if (!match) return null;
  return { slug: skillSlug(match[1]), prompt: (match[2] || "").trim() };
}

export function requestedSkill(skills, request) {
  if (!request?.slug) return undefined;
  return skills.find(skill => skill.enabled && (
    skillSlug(skill.title) === request.slug || skillSlug(skillMetadata(skill.content).name) === request.slug
  ));
}

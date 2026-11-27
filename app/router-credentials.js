export function routerOwner() {
  const storage = "prism.openrouter.owner";
  const owner = localStorage.getItem(storage) || crypto.randomUUID();
  localStorage.setItem(storage, owner);
  return owner;
}


export const localRouterProfile = () => ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);

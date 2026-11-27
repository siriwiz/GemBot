export const agentAccents = [
  {
    "id": "purple",
    "label": "Violet",
    "light": "#7c3aed",
    "dark": "#b794ff"
  },
  {
    "id": "blue",
    "label": "Blue",
    "light": "#2563eb",
    "dark": "#82adff"
  },
  {
    "id": "cyan",
    "label": "Cyan",
    "light": "#087e9b",
    "dark": "#4dd7ee"
  },
  {
    "id": "mint",
    "label": "Mint",
    "light": "#13816b",
    "dark": "#55d9b5"
  },
  {
    "id": "emerald",
    "label": "Emerald",
    "light": "#168447",
    "dark": "#62dca0"
  },
  {
    "id": "lime",
    "label": "Lime",
    "light": "#577e0b",
    "dark": "#b4db5d"
  },
  {
    "id": "orange",
    "label": "Amber",
    "light": "#b86b08",
    "dark": "#f4bc5c"
  },
  {
    "id": "coral",
    "label": "Coral",
    "light": "#cf5738",
    "dark": "#ff9b7b"
  },
  {
    "id": "red",
    "label": "Red",
    "light": "#c93848",
    "dark": "#ff8693"
  },
  {
    "id": "rose",
    "label": "Rose",
    "light": "#bd3d7d",
    "dark": "#f69bcb"
  },
  {
    "id": "indigo",
    "label": "Indigo",
    "light": "#4f46d6",
    "dark": "#a8a2ff"
  },
  {
    "id": "ink",
    "label": "Graphite",
    "light": "#414b60",
    "dark": "#bac6db"
  }
];
export function agentAccent(color) { return agentAccents.find(item=>item.id === (color === "violet" ? "purple" : color)) || agentAccents[0]; }
export const agentAccentClass = color => "agent-accent-scope agent-accent-" + agentAccent(color).id;

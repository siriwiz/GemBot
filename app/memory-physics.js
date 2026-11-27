import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from "d3-force";

export function createMemoryPhysics(flow, graph) {
  const particles = graph.nodes.map(({ id, position, data }) => ({
    id, ...position, anchor: { ...position }, kind: data.kind,
  }));
  const byId = new Map(particles.map(particle => [particle.id, particle]));
  const links = graph.edges.map(({ source, target }) => ({ source, target }));
  let lastPaint = 0;
  let running = false;

  const simulation = forceSimulation(particles).stop()
    .force("links", forceLink(links).id(node => node.id).distance(185).strength(.055))
    .force("collision", forceCollide(node => node.kind === "tag" ? 45 : 84).strength(.72))
    .force("charge", forceManyBody().strength(-175).distanceMax(370))
    .force("x", forceX(node => node.anchor.x).strength(.07))
    .force("y", forceY(node => node.anchor.y).strength(.07))
    .velocityDecay(.34)
    .alphaDecay(.087)
    .on("tick", () => {
      const now = performance.now();
      if (now - lastPaint < 33 && simulation.alpha() > .003) return;
      lastPaint = now;
      // Snapshot coordinates before handing the update to React Flow's queue.
      const positions = new Map(particles.filter(particle => particle.fx === undefined)
        .map(({ id, x, y }) => [id, { x, y }]));
      flow.setNodes(nodes => {
        if (!running) return nodes;
        return nodes.map(node => {
          const position = positions.get(node.id);
          if (!position || node.dragging || Math.hypot(position.x - node.position.x, position.y - node.position.y) < .15) return node;
          return { ...node, position };
        });
      });
    });

  function pause() {
    running = false;
    simulation.stop();
  }

  return {
    pause,
    release(dragged) {
      for (const node of dragged) {
        const particle = byId.get(node.id);
        if (!particle) continue;
        particle.fx = node.position.x;
        particle.fy = node.position.y;
      }
    },
    settle(dragged = []) {
      const positions = new Map(flow.getNodes().map(node => [node.id, node.position]));
      for (const { id, position } of dragged) positions.set(id, position);
      for (const particle of particles) {
        const position = positions.get(particle.id);
        if (position) Object.assign(particle, position, { vx: 0, vy: 0 });
      }
      running = true;
      simulation.alpha(dragged.length ? .55 : .36).restart();
    },
    dispose() { pause(); simulation.on("tick", null); },
  };
}

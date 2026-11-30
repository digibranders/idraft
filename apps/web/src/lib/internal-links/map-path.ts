/** One drawn link, from a page to the page it opens. */
export interface PathEdge {
  from: string;
  to: string;
}

/**
 * The fewest clicks from one page to another over the drawn links (a breadth first search that follows each link in
 * its direction). Returns the pages from `from` to `to`, both included, or null when no run of links leads there.
 * The same page is a path of one page.
 */
export function shortestPath(edges: readonly PathEdge[], from: string, to: string): string[] | null {
  if (from === to) return [from];
  const next = new Map<string, string[]>();
  for (const edge of edges) {
    const list = next.get(edge.from);
    if (list === undefined) next.set(edge.from, [edge.to]);
    else list.push(edge.to);
  }
  const before = new Map<string, string>([[from, from]]);
  let level = [from];
  while (level.length > 0) {
    const following: string[] = [];
    for (const id of level) {
      for (const other of next.get(id) ?? []) {
        if (before.has(other)) continue;
        before.set(other, id);
        if (other === to) {
          const path = [to];
          for (let at = to; at !== from;) {
            at = before.get(at) ?? from;
            path.push(at);
          }
          return path.reverse();
        }
        following.push(other);
      }
    }
    level = following;
  }
  return null;
}

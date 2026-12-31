import { describe, it, expect } from "vitest";
import { assignClusters, computeGraphData } from "@/lib/graph.utils";
import type { Code, Segment } from "@/types";

const code = (id: string): Code => ({ id, projectId: "p", name: id, color: "#000", createdAt: 0 });
const segment = (id: string, codeIds: string[]): Segment => ({
  id, documentId: "d", projectId: "p", start: 0, end: 1, text: "x", codeIds, createdAt: 0,
});

describe("computeGraphData", () => {
  const codes = ["a", "b", "c"].map(code);
  const segments = [segment("s1", ["a", "b"]), segment("s2", ["b", "a"]), segment("s3", ["c"])];

  it("returns edges with string endpoints so React Flow can draw them", () => {
    const { edges } = computeGraphData(codes, segments, 800, 600);
    expect(edges).toEqual([{ id: "a:b", source: "a", target: "b", weight: 2 }]);
  });

  it("groups co-occurring codes into the same cluster", () => {
    const { nodes, edges } = computeGraphData(codes, segments, 800, 600);
    const cluster = Object.fromEntries(assignClusters(nodes, edges).map((n) => [n.id, n.cluster]));
    expect(cluster.a).toBe(cluster.b);
    expect(cluster.c).not.toBe(cluster.a);
  });
});

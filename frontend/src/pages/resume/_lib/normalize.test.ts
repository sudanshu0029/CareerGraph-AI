import { describe, expect, it } from "vitest";
import { normalizeRoadmap, normalizeSkills, toPercent } from "./normalize.ts";

describe("FastAPI resume results", () => {
  it("keeps low percentage scores on the backend's 0–100 scale", () => {
    expect(toPercent(0.75)).toBe(0.75);
    expect(toPercent(1)).toBe(1);
    expect(toPercent(72.31)).toBe(72.31);
    expect(toPercent(null)).toBeNull();
    expect(toPercent(Number.NaN)).toBeNull();
  });

  it("preserves the backend's skill priority and prerequisite roadmap order", () => {
    expect(normalizeSkills([{ skill: "nlp", weight: 8, priority: "high" }])[0]).toMatchObject({
      name: "nlp", weight: 8, priority: "High", prioritySource: "backend",
    });
    const steps = normalizeRoadmap([
      { title: "Natural Language Processing", skill: "nlp", why_learn: "Process language", topics: ["Tokenization"], prerequisites: [] },
      { title: "Transformers", skill: "transformers", prerequisites: ["nlp"] },
    ]);
    expect(steps.map(step => step.title)).toEqual(["Natural Language Processing", "Transformers"]);
    expect(steps[0].extras).toContainEqual({ label: "Why learn", value: "Process language" });
    expect(steps[1].extras).toContainEqual({ label: "Prerequisites", value: "nlp" });
  });
});

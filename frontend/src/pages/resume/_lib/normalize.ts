import type { RoadmapItem, SkillItem } from "@/lib/api/types.ts";

export type Priority = "High" | "Medium" | "Low";

export type NormalizedSkill = {
  name: string;
  weight?: number;
  priority?: Priority;
  /** Where the priority came from, so the UI can be transparent about it. */
  prioritySource?: "backend" | "weight";
};

export type NormalizedRoadmapStep = {
  title: string;
  skill?: string;
  priority?: Priority;
  description?: string;
  resources: string[];
  extras: { label: string; value: string }[];
};

const KNOWN_ROADMAP_KEYS = new Set(["skill", "priority", "title", "description", "resources", "name"]);

function toPriority(value: unknown): Priority | undefined {
  if (typeof value !== "string") return undefined;
  const v = value.trim().toLowerCase();
  if (v.startsWith("high") || v === "critical") return "High";
  if (v.startsWith("med")) return "Medium";
  if (v.startsWith("low")) return "Low";
  return undefined;
}

function humanize(key: string) {
  return key.replace(/[_-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

/** FastAPI returns match_score as a percentage, including values below 1%. */
export function toPercent(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, value));
}

export function normalizeSkills(items: SkillItem[] | undefined): NormalizedSkill[] {
  if (!Array.isArray(items)) return [];
  const skills = items
    .map((item): NormalizedSkill | null => {
      if (typeof item === "string") return item.trim() ? { name: item.trim() } : null;
      if (!item || typeof item !== "object") return null;
      const name = item.skill ?? item.name;
      if (typeof name !== "string" || !name.trim()) return null;
      const priority = toPriority(item.priority);
      return {
        name: name.trim(),
        weight: typeof item.weight === "number" ? item.weight : undefined,
        priority,
        prioritySource: priority ? "backend" : undefined,
      };
    })
    .filter((s): s is NormalizedSkill => s !== null);

  // If the backend gave role weights but no priority, rank relative to the heaviest weight.
  const maxWeight = Math.max(0, ...skills.map((s) => s.weight ?? 0));
  if (maxWeight > 0) {
    for (const s of skills) {
      if (s.priority || s.weight === undefined) continue;
      const ratio = s.weight / maxWeight;
      s.priority = ratio >= 0.67 ? "High" : ratio >= 0.34 ? "Medium" : "Low";
      s.prioritySource = "weight";
    }
  }
  return skills;
}

export function normalizeRoadmap(items: RoadmapItem[] | undefined): NormalizedRoadmapStep[] {
  if (!Array.isArray(items)) return [];
  return items
    .map((item): NormalizedRoadmapStep | null => {
      if (typeof item === "string") {
        return item.trim() ? { title: item.trim(), resources: [], extras: [] } : null;
      }
      if (!item || typeof item !== "object") return null;
      const title = [item.title, item.skill, item.name].find(
        (v): v is string => typeof v === "string" && v.trim().length > 0,
      );
      if (!title) return null;
      const extras = Object.entries(item)
        .filter(([key]) => !KNOWN_ROADMAP_KEYS.has(key))
        .flatMap(([key, value]) => {
          if (typeof value === "string" || typeof value === "number") {
            return [{ label: humanize(key), value: String(value) }];
          }
          if (Array.isArray(value) && value.every((v) => typeof v === "string")) {
            return value.length ? [{ label: humanize(key), value: value.join(", ") }] : [];
          }
          return [];
        });
      return {
        title,
        skill: typeof item.skill === "string" && item.skill !== title ? item.skill : undefined,
        priority: toPriority(item.priority),
        description: typeof item.description === "string" ? item.description : undefined,
        resources: Array.isArray(item.resources)
          ? item.resources.filter((r): r is string => typeof r === "string")
          : [],
        extras,
      };
    })
    .filter((s): s is NormalizedRoadmapStep => s !== null);
}

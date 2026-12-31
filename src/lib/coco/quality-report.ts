import {
  allowed,
  byPriority,
  safeQuestion,
  suggest,
  title,
  type Counts,
  type Decision,
  type Destination,
  type Group,
  type Scope,
  type Summary,
} from "./quality";
import { choices, choiceLabel, isOrderPattern, isReview, orderExamples, privateReview, reviewKey } from "./web-review";

export type Bucket = {
  scope: string;
  question: string | null;
  topic: string | null;
  outcome: string;
  repeated: boolean;
  vote: string | null;
  wanted: string | null;
  revision: number;
  _count: { _all: number };
  _max: { createdAt: Date | null };
};
type Rule = { scope: string; question: string; topic: string | null; state: string; revision: number; updatedAt: Date };
const empty = (): Counts => ({ total: 0, miss: 0, good: 0, bad: 0, errors: 0, repeats: 0, issues: 0 });
function add(c: Counts, b: Bucket) {
  const n = b._count._all;
  c.total += n;
  if (b.outcome === "miss") c.miss += n;
  if (b.outcome === "error") c.errors += n;
  if (b.vote === "good") c.good += n;
  if (b.vote === "bad") c.bad += n;
  if (b.repeated) c.repeats += n;
  const issues = b.vote === "bad" || b.outcome !== "answer" || b.repeated ? n : 0;
  c.issues += issues;
  return issues;
}

export function summarize(rows: Bucket[], prior: Bucket[], rules: Rule[], days: number, from: Date): Summary {
  const report: Summary = {
    counts: empty(),
    previous: empty(),
    groups: [],
    protectedGroups: [],
    omitted: 0,
    days,
    from: from.toISOString(),
  };
  type Entry = { group: Group; votes: Map<Destination, number>; topics: Map<string, number> };
  const groups = new Map<string, Entry>();
  function group(scope: Scope, question: string) {
    const key = scope + "/" + question;
    let entry = groups.get(key);
    if (!entry) {
      entry = {
        group: {
          ...empty(),
          scope,
          question,
          previous: 0,
          recent: 0,
          last: "",
          revision: 0,
          state: "open",
          active: null,
          original: null,
          proposed: null,
          support: 0,
          before: 0,
        },
        votes: new Map(),
        topics: new Map(),
      };
      groups.set(key, entry);
    }
    return entry;
  }
  function valid(scope: string): scope is Scope {
    return scope === "ADMIN" || scope === "SOCIO";
  }
  function bucketKey(b: Bucket) {
    if (isOrderPattern(b.question)) return reviewKey(b.question);
    if (b.question && safeQuestion(b.question) === b.question) return b.question;
    return privateReview;
  }
  for (const rule of rules) {
    if (!valid(rule.scope) || (!isReview(rule.question) && safeQuestion(rule.question) !== rule.question)) continue;
    const g = group(rule.scope, rule.question).group;
    g.state = rule.state as Decision;
    g.revision = rule.revision;
    if (!isReview(g.question) && g.state === "approved" && allowed(g.scope, rule.topic)) g.active = rule.topic;
    g.last = rule.updatedAt.toISOString();
  }
  for (const b of prior) {
    const issues = add(report.previous, b);
    if (!valid(b.scope)) continue;
    const key = bucketKey(b);
    if (key !== privateReview || issues) group(b.scope, key).group.previous += b._count._all;
  }
  for (const b of rows) {
    const signals = add(report.counts, b);
    if (!valid(b.scope)) continue;
    const n = b._count._all;
    const key = bucketKey(b);
    if (key === privateReview) {
      report.omitted += n;
      if (!signals) continue;
    }
    const { group: g, votes, topics } = group(b.scope, key);
    const issues = add(g, b);
    const at = b._max.createdAt?.toISOString() ?? "";
    if (at > g.last) g.last = at;
    const before = g.revision !== b.revision && g.state !== "open";
    if (isReview(key)) {
      const label = isOrderPattern(b.question)
        ? orderExamples[b.question]
        : allowed(g.scope, b.wanted)
          ? "Buscaba · " + title(b.wanted)
          : allowed(g.scope, b.topic)
            ? "COCO interpretó · " + title(b.topic)
            : "Sin coincidencia";
      const variants = (g.variants ??= []);
      let variant = variants.find((v) => v.label === label);
      if (!variant) {
        variant = { label, total: 0, recent: 0, selections: {} };
        variants.push(variant);
      }
      variant.total += n;
      const choice = choices.find((c) => c === b.wanted);
      if (choice && isOrderPattern(b.question)) {
        const option = choiceLabel(choice, b.scope === "ADMIN");
        variant.selections[option] = (variant.selections[option] ?? 0) + n;
      }
      if (!before) variant.recent += issues;
    }
    if (before) {
      g.before += n;
      continue;
    }
    g.recent += issues;
    if (isReview(key)) continue;
    if (b.topic) topics.set(b.topic, (topics.get(b.topic) ?? 0) + n);
    if (b.vote === "bad" && allowed(g.scope, b.wanted)) votes.set(b.wanted, (votes.get(b.wanted) ?? 0) + n);
  }
  for (const { group: g, votes, topics } of groups.values()) {
    if (!g.total && g.state !== "approved") continue;
    if (isReview(g.question)) {
      g.variants?.sort((a, b) => b.recent - a.recent || b.total - a.total || a.label.localeCompare(b.label));
      report.protectedGroups.push(g);
      continue;
    }
    g.original = [...topics].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const ranking = [...votes].sort((a, b) => b[1] - a[1]);
    const best = ranking[0];
    const candidate = best ? (best[1] !== ranking[1]?.[1] ? best[0] : null) : suggest(g.question, g.scope);
    if (candidate && candidate !== g.original && candidate !== g.active) {
      g.proposed = candidate;
      g.support = votes.get(candidate) ?? 0;
    }
    report.groups.push(g);
  }
  report.groups.sort(byPriority);
  report.protectedGroups.sort(byPriority);
  return report;
}
